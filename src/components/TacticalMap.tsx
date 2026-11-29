import React, { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { GeoJSONSource, MapMouseEvent, StyleSpecification } from 'maplibre-gl';
import type {
  ActiveZone,
  GpsPoint,
  LatLng,
  MapTheme,
  PlayerState,
  RadarPing,
} from '../types/game';

import {
  createCirclePolygon,
  haversineMeters,
  movePointByBearing,
  polygonCentroid,
  roundCoord,
  translatePolygon,
} from '../game/geo';
import { getCallsignInitial, type VisiblePlayerMarker } from '../game/rules';

if (typeof window !== 'undefined' && maplibreWorkerUrl) {
  maplibregl.setWorkerUrl(maplibreWorkerUrl);
}

interface TacticalMapProps {
  center: LatLng;
  mapTheme: MapTheme;
  activeZone: ActiveZone;
  nextZonePreview?: ActiveZone | null;
  visibleMarkers?: VisiblePlayerMarker[];
  pings?: RadarPing[];
  viewerId?: string;
  centerLabel?: string;
  nowMs?: number;
  recenterSignal?: number;
  editableZone?: boolean;
  clickToAddPolygonPoint?: boolean;
  syncCircleWithMapZoom?: boolean;
  fitZoneSignal?: number;
  zoomCommand?: { seq: number; delta: number };
  onZoneChange?: (zone: ActiveZone) => void;
  onZoomResizeDiameter?: (diameterMeters: number) => void;
  viewerTrail?: GpsPoint[];
  showTrailsForPlayers?: PlayerState[];
  className?: string;
}

const SATELLITE_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    'esri-imagery': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution: 'Imagery © Esri',
    },
    'esri-labels': {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 19,
    },
  },
  layers: [
    {
      id: 'esri-imagery-layer',
      type: 'raster',
      source: 'esri-imagery',
    },
    {
      id: 'esri-labels-layer',
      type: 'raster',
      source: 'esri-labels',
      paint: {
        'raster-opacity': 0.85,
      },
    },
  ],
};

function getMapStyle(theme: MapTheme): string | StyleSpecification {
  switch (theme) {
    case 'night':
      return 'https://tiles.openfreemap.org/styles/dark';
    case 'standard':
      return 'https://tiles.openfreemap.org/styles/liberty';
    case 'snow':
      return 'https://tiles.openfreemap.org/styles/positron';
    case 'satellite':
      return SATELLITE_STYLE;
  }
}

type GeoJsonData = Parameters<GeoJSONSource['setData']>[0];

function zoneToGeoJson(zone: ActiveZone | null | undefined): GeoJsonData {
  if (!zone || zone.shape === 'off') {
    return { type: 'FeatureCollection', features: [] };
  }
  if (zone.shape === 'circle') {
    const ring = createCirclePolygon(zone.center, zone.diameterMeters, 72);
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'Polygon',
            coordinates: [ring],
          },
        },
      ],
    };
  }
  if (zone.polygon.length >= 3) {
    const ring = zone.polygon.map((pt) => [pt.lng, pt.lat] as [number, number]);
    ring.push(ring[0]);
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'Polygon',
            coordinates: [ring],
          },
        },
      ],
    };
  }
  return { type: 'FeatureCollection', features: [] };
}

function trailsToGeoJson(players: PlayerState[] | undefined): GeoJsonData {
  if (!players || players.length === 0) {
    return { type: 'FeatureCollection', features: [] };
  }
  const features = players
    .filter((p) => p.trail.length >= 2)
    .map((p) => ({
      type: 'Feature' as const,
      properties: { color: p.color || '#10B981' },
      geometry: {
        type: 'LineString' as const,
        coordinates: p.trail.map((pt) => [pt.lng, pt.lat]),
      },
    }));
  return { type: 'FeatureCollection', features };
}

function computeHeadingDeg(from: LatLng, to: LatLng): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const dLng = toRad(to.lng - from.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/**
 * Generates alternating left/right boot footprint GeoJSON points along the player's walked GPS trail
 * exclusively when the Snow map theme is active.
 */
function snowFootprintsToGeoJson(
  trail: GpsPoint[] | undefined,
  isSnowTheme: boolean
): { footprints: GeoJsonData; trackLine: GeoJsonData } {
  if (!isSnowTheme || !trail || trail.length < 2) {
    return {
      footprints: { type: 'FeatureCollection', features: [] },
      trackLine: { type: 'FeatureCollection', features: [] },
    };
  }

  const strideMeters = 3.4;
  const lateralOffsetMeters = 0.55;
  const rawSteps: { lng: number; lat: number; bearing: number; isLeft: boolean }[] = [];
  let carryMeters = 1.6; // Drop first step shortly after start
  let isLeft = true;

  for (let i = 1; i < trail.length; i++) {
    const a = trail[i - 1];
    const b = trail[i];
    const segDist = haversineMeters(a, b);
    if (segDist < 0.4 || segDist > 400) continue;

    const bearing = computeHeadingDeg(a, b);
    let distAlong = strideMeters - carryMeters;

    while (distAlong <= segDist) {
      const ratio = distAlong / segDist;
      const baseLat = a.lat + (b.lat - a.lat) * ratio;
      const baseLng = a.lng + (b.lng - a.lng) * ratio;
      const sideBearing = (bearing + (isLeft ? -90 : 90) + 360) % 360;
      const offsetPt = movePointByBearing(
        { lat: baseLat, lng: baseLng },
        lateralOffsetMeters,
        sideBearing
      );
      rawSteps.push({
        lng: offsetPt.lng,
        lat: offsetPt.lat,
        bearing: Math.round(bearing),
        isLeft,
      });
      isLeft = !isLeft;
      distAlong += strideMeters;
    }

    carryMeters = segDist - (distAlong - strideMeters);
  }

  // Guarantee at least a pair of visible steps if total walked distance was short (1.5m–3.3m)
  if (rawSteps.length === 0) {
    const first = trail[0];
    const last = trail[trail.length - 1];
    if (haversineMeters(first, last) >= 1.2) {
      const bearing = Math.round(computeHeadingDeg(first, last));
      const mid = { lat: (first.lat + last.lat) / 2, lng: (first.lng + last.lng) / 2 };
      const leftPt = movePointByBearing(first, lateralOffsetMeters, (bearing + 270) % 360);
      const rightPt = movePointByBearing(mid, lateralOffsetMeters, (bearing + 90) % 360);
      rawSteps.push(
        { lng: leftPt.lng, lat: leftPt.lat, bearing, isLeft: true },
        { lng: rightPt.lng, lat: rightPt.lat, bearing, isLeft: false }
      );
    }
  }

  const recentSteps = rawSteps.slice(-160);
  const total = Math.max(1, recentSteps.length);
  const features = recentSteps.map((step, idx) => ({
    type: 'Feature' as const,
    properties: {
      icon: step.isLeft ? 'fk-footprint-left' : 'fk-footprint-right',
      bearing: step.bearing,
      opacity: Number((0.36 + 0.54 * ((idx + 1) / total)).toFixed(2)),
    },
    geometry: {
      type: 'Point' as const,
      coordinates: [step.lng, step.lat],
    },
  }));

  const trackLine: GeoJsonData = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: trail.slice(-200).map((pt) => [pt.lng, pt.lat]),
        },
      },
    ],
  };

  return {
    footprints: { type: 'FeatureCollection', features },
    trackLine,
  };
}

function createBootprintImageData(side: 'left' | 'right'): ImageData | null {
  if (typeof document === 'undefined') return null;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.rotate((side === 'left' ? -7 : 7) * (Math.PI / 180));

  // Crisp winter snow rim highlight (offset 1.5px down-right)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.beginPath();
  ctx.ellipse(1.5, -9.5, 9.5, 13.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(1.5, 14.5, 7.5, 8.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Deep slate-blue compressed snow boot sole + heel block
  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.ellipse(0, -11, 9, 13, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(0, 13, 7, 8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle boot tread grooves across forefoot
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.65)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-6.5, -14);
  ctx.lineTo(6.5, -14);
  ctx.moveTo(-7, -8);
  ctx.lineTo(7, -8);
  ctx.moveTo(-5, 12);
  ctx.lineTo(5, 12);
  ctx.stroke();

  ctx.restore();
  return ctx.getImageData(0, 0, size, size);
}

function escapeHtml(str: string): string {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export const TacticalMap: React.FC<TacticalMapProps> = ({
  center,
  mapTheme,
  activeZone,
  nextZonePreview = null,
  visibleMarkers = [],
  pings = [],
  viewerId,
  centerLabel,
  nowMs = Date.now(),
  recenterSignal = 0,
  editableZone = false,
  clickToAddPolygonPoint = false,
  syncCircleWithMapZoom = false,
  fitZoneSignal = 0,
  zoomCommand,
  onZoneChange,
  onZoomResizeDiameter,
  viewerTrail,
  showTrailsForPlayers,
  className = 'w-full h-full',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const styleReadyRef = useRef<boolean>(false);
  const currentStyleThemeRef = useRef<MapTheme | null>(null);
  const programmaticCameraRef = useRef<boolean>(false);
  const pingMarkersRef = useRef<
    Map<string, { marker: maplibregl.Marker; el: HTMLDivElement; sig: string; pingedAt: number }>
  >(new Map());
  const playerMarkersRef = useRef<
    Map<string, { marker: maplibregl.Marker; el: HTMLDivElement; sig: string }>
  >(new Map());
  const fallbackMarkerRef = useRef<{
    marker: maplibregl.Marker;
    el: HTMLDivElement;
    sig: string;
  } | null>(null);
  const editorMarkersRef = useRef<maplibregl.Marker[]>([]);
  const isDraggingEditorRef = useRef(false);

  // Latest props stored in refs so MapLibre callbacks never go stale
  const activeZoneRef = useRef(activeZone);
  activeZoneRef.current = activeZone;
  const nextZonePreviewRef = useRef(nextZonePreview);
  nextZonePreviewRef.current = nextZonePreview;
  const viewerTrailRef = useRef(viewerTrail);
  viewerTrailRef.current = viewerTrail;
  const mapThemeRef = useRef(mapTheme);
  mapThemeRef.current = mapTheme;
  const trailsRef = useRef(showTrailsForPlayers);
  trailsRef.current = showTrailsForPlayers;
  const editableRef = useRef(editableZone);
  editableRef.current = editableZone;
  const clickAddRef = useRef(clickToAddPolygonPoint);
  clickAddRef.current = clickToAddPolygonPoint;
  const syncZoomCircleRef = useRef(syncCircleWithMapZoom);
  syncZoomCircleRef.current = syncCircleWithMapZoom;
  const onZoneChangeRef = useRef(onZoneChange);
  onZoneChangeRef.current = onZoneChange;
  const onZoomResizeRef = useRef(onZoomResizeDiameter);
  onZoomResizeRef.current = onZoomResizeDiameter;

  const ensureAndSyncGeoJsonLayers = (forceReady = false) => {
    const map = mapRef.current;
    if (!map) return;
    if (forceReady) {
      styleReadyRef.current = true;
    }
    if (!styleReadyRef.current && !map.isStyleLoaded()) return;

    const activeData = zoneToGeoJson(activeZoneRef.current);
    const previewData = zoneToGeoJson(nextZonePreviewRef.current);
    const trailsData = trailsToGeoJson(trailsRef.current);
    const snowData = snowFootprintsToGeoJson(
      viewerTrailRef.current,
      mapThemeRef.current === 'snow'
    );

    try {
      // Register Snow bootprint icons once per style load
      if (!map.hasImage('fk-footprint-left')) {
        const leftImg = createBootprintImageData('left');
        if (leftImg) map.addImage('fk-footprint-left', leftImg, { pixelRatio: 2 });
      }
      if (!map.hasImage('fk-footprint-right')) {
        const rightImg = createBootprintImageData('right');
        if (rightImg) map.addImage('fk-footprint-right', rightImg, { pixelRatio: 2 });
      }

      // 1. Active Play Zone (translucent emerald fill + crisp stroke)
      if (!map.getSource('fk-active-zone')) {
        map.addSource('fk-active-zone', { type: 'geojson', data: activeData });
        map.addLayer({
          id: 'fk-active-zone-fill',
          type: 'fill',
          source: 'fk-active-zone',
          paint: {
            'fill-color': '#10B981',
            'fill-opacity': 0.14,
          },
        });
        map.addLayer({
          id: 'fk-active-zone-line',
          type: 'line',
          source: 'fk-active-zone',
          paint: {
            'line-color': '#34D399',
            'line-width': 3,
            'line-opacity': 0.96,
          },
        });
      } else {
        (map.getSource('fk-active-zone') as GeoJSONSource).setData(activeData);
      }

      // 2. Next Shrink / Curfew Preview (dashed amber inner boundary)
      if (!map.getSource('fk-next-zone')) {
        map.addSource('fk-next-zone', { type: 'geojson', data: previewData });
        map.addLayer({
          id: 'fk-next-zone-fill',
          type: 'fill',
          source: 'fk-next-zone',
          paint: {
            'fill-color': '#F59E0B',
            'fill-opacity': 0.06,
          },
        });
        map.addLayer({
          id: 'fk-next-zone-line',
          type: 'line',
          source: 'fk-next-zone',
          paint: {
            'line-color': '#F59E0B',
            'line-width': 2.25,
            'line-dasharray': [3, 3],
            'line-opacity': 0.92,
          },
        });
      } else {
        (map.getSource('fk-next-zone') as GeoJSONSource).setData(previewData);
      }

      // 3. Post-Round Breadcrumb Trails
      if (!map.getSource('fk-trails')) {
        map.addSource('fk-trails', { type: 'geojson', data: trailsData });
        map.addLayer({
          id: 'fk-trails-line',
          type: 'line',
          source: 'fk-trails',
          layout: {
            'line-cap': 'round',
            'line-join': 'round',
          },
          paint: {
            'line-color': ['get', 'color'],
            'line-width': 4,
            'line-opacity': 0.92,
          },
        });
      } else {
        (map.getSource('fk-trails') as GeoJSONSource).setData(trailsData);
      }
      // 4. Snow Map Walked Footprints (soft track indent + alternating boot prints)
      if (!map.getSource('fk-snow-track')) {
        map.addSource('fk-snow-track', { type: 'geojson', data: snowData.trackLine });
        map.addLayer({
          id: 'fk-snow-track-line',
          type: 'line',
          source: 'fk-snow-track',
          layout: {
            'line-cap': 'round',
            'line-join': 'round',
          },
          paint: {
            'line-color': '#94A3B8',
            'line-width': 2.5,
            'line-dasharray': [1.5, 2.5],
            'line-opacity': 0.42,
          },
        });
      } else {
        (map.getSource('fk-snow-track') as GeoJSONSource).setData(snowData.trackLine);
      }

      if (!map.getSource('fk-snow-footprints')) {
        map.addSource('fk-snow-footprints', { type: 'geojson', data: snowData.footprints });
        map.addLayer({
          id: 'fk-snow-footprints-layer',
          type: 'symbol',
          source: 'fk-snow-footprints',
          layout: {
            'icon-image': ['get', 'icon'],
            'icon-rotate': ['get', 'bearing'],
            'icon-rotation-alignment': 'map',
            'icon-pitch-alignment': 'map',
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
            'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 0.36, 15, 0.58, 18, 0.88],
          },
          paint: {
            'icon-opacity': ['get', 'opacity'],
          },
        });
      } else {
        (map.getSource('fk-snow-footprints') as GeoJSONSource).setData(snowData.footprints);
      }
    } catch {
      // Style is mid-swap; style.load / load will immediately re-sync.
    }
  };

  // Initialize MapLibre GL JS instance once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialZoom =
      activeZone.shape === 'circle'
        ? activeZone.diameterMeters > 3000
          ? 12.0
          : activeZone.diameterMeters > 1200
          ? 13.1
          : 14.1
        : 14.0;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: getMapStyle(mapTheme),
      center: [center.lng, center.lat],
      zoom: initialZoom,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    });
    map.touchZoomRotate.disableRotation();

    currentStyleThemeRef.current = mapTheme;
    styleReadyRef.current = false;
    mapRef.current = map;

    map.on('style.load', () => {
      ensureAndSyncGeoJsonLayers(true);
    });
    map.on('load', () => {
      ensureAndSyncGeoJsonLayers(true);
    });

    // When editing a circular zone on mobile/desktop, user pinch-zoom or wheel-zoom smoothly resizes the circle
    map.on('zoom', (e) => {
      if (
        !syncZoomCircleRef.current ||
        !onZoomResizeRef.current ||
        programmaticCameraRef.current ||
        !e.originalEvent
      ) {
        return;
      }
      const z = activeZoneRef.current;
      if (z.shape !== 'circle' || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      if (rect.width < 80) return;
      const midY = rect.height / 2;
      const spanPx = Math.min(rect.width, rect.height) * 0.72;
      const leftPt = map.unproject([(rect.width - spanPx) / 2, midY]);
      const rightPt = map.unproject([(rect.width + spanPx) / 2, midY]);
      const rawMeters = haversineMeters(
        { lat: leftPt.lat, lng: leftPt.lng },
        { lat: rightPt.lat, lng: rightPt.lng }
      );
      const clamped = Math.max(200, Math.min(6000, Math.round(rawMeters / 10) * 10));
      if (Math.abs(clamped - z.diameterMeters) >= 15) {
        onZoomResizeRef.current(clamped);
      }
    });

    map.on('click', (e: MapMouseEvent) => {
      if (!editableRef.current || !onZoneChangeRef.current || isDraggingEditorRef.current) return;
      const z = activeZoneRef.current;
      const clicked: LatLng = {
        lat: roundCoord(e.lngLat.lat),
        lng: roundCoord(e.lngLat.lng),
      };
      if (z.shape === 'circle') {
        onZoneChangeRef.current({ ...z, center: clicked });
      } else if (z.shape === 'polygon' && clickAddRef.current && z.polygon.length < 12) {
        const nextPoly = [...z.polygon, clicked];
        onZoneChangeRef.current({
          ...z,
          polygon: nextPoly,
          center: polygonCentroid(nextPoly),
        });
      }
    });

    const resizeObserver = new ResizeObserver(() => {
      map.resize();
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
      pingMarkersRef.current.forEach((entry) => entry.marker.remove());
      pingMarkersRef.current.clear();
      playerMarkersRef.current.forEach((entry) => entry.marker.remove());
      playerMarkersRef.current.clear();
      if (fallbackMarkerRef.current) {
        fallbackMarkerRef.current.marker.remove();
        fallbackMarkerRef.current = null;
      }
      editorMarkersRef.current.forEach((m) => m.remove());
      editorMarkersRef.current = [];
      map.remove();
      mapRef.current = null;
      styleReadyRef.current = false;
      currentStyleThemeRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch OpenFreeMap / Esri Satellite styles cleanly without tearing down map
  useEffect(() => {
    const map = mapRef.current;
    if (!map || currentStyleThemeRef.current === mapTheme) return;
    currentStyleThemeRef.current = mapTheme;
    styleReadyRef.current = false;
    map.setStyle(getMapStyle(mapTheme));
  }, [mapTheme]);

  // Smooth recenter on explicit signal
  useEffect(() => {
    const map = mapRef.current;
    if (!map || recenterSignal <= 0) return;
    programmaticCameraRef.current = true;
    map.easeTo({
      center: [center.lng, center.lat],
      zoom: Math.max(map.getZoom(), 14.5),
      duration: 450,
    });
    const t = window.setTimeout(() => {
      programmaticCameraRef.current = false;
    }, 500);
    return () => window.clearTimeout(t);
  }, [recenterSignal, center.lat, center.lng]);

  // Smoothly frame active circular zone when slider changes size
  useEffect(() => {
    const map = mapRef.current;
    if (!map || fitZoneSignal <= 0 || activeZone.shape !== 'circle') return;
    const ring = createCirclePolygon(activeZone.center, activeZone.diameterMeters, 24);
    const bounds = new maplibregl.LngLatBounds(ring[0], ring[0]);
    for (const pt of ring) bounds.extend(pt);
    programmaticCameraRef.current = true;
    map.fitBounds(bounds, { padding: 52, maxZoom: 17.5, duration: 220 });
    const t = window.setTimeout(() => {
      programmaticCameraRef.current = false;
    }, 280);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitZoneSignal]);

  // Explicit + / - zoom button command (also resizes circle if syncCircleWithMapZoom is active)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !zoomCommand || zoomCommand.seq <= 0) return;
    const targetZoom = Math.max(9, Math.min(19, map.getZoom() + zoomCommand.delta));
    programmaticCameraRef.current = true;
    map.easeTo({ zoom: targetZoom, duration: 220 });
    const t = window.setTimeout(() => {
      programmaticCameraRef.current = false;
      if (
        syncZoomCircleRef.current &&
        onZoomResizeRef.current &&
        activeZoneRef.current.shape === 'circle' &&
        containerRef.current
      ) {
        const rect = containerRef.current.getBoundingClientRect();
        const midY = rect.height / 2;
        const spanPx = Math.min(rect.width, rect.height) * 0.72;
        const leftPt = map.unproject([(rect.width - spanPx) / 2, midY]);
        const rightPt = map.unproject([(rect.width + spanPx) / 2, midY]);
        const rawMeters = haversineMeters(
          { lat: leftPt.lat, lng: leftPt.lng },
          { lat: rightPt.lat, lng: rightPt.lng }
        );
        const clamped = Math.max(200, Math.min(6000, Math.round(rawMeters / 10) * 10));
        onZoomResizeRef.current(clamped);
      }
    }, 240);
    return () => window.clearTimeout(t);
  }, [zoomCommand]);

  // Sync GeoJSON Zone, Snow Footprints & Trail layers whenever zone, theme, or trails update
  useEffect(() => {
    ensureAndSyncGeoJsonLayers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeZone, nextZonePreview, showTrailsForPlayers, viewerTrail, mapTheme]);

  // Fit bounds automatically in post-round trails view
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !showTrailsForPlayers || showTrailsForPlayers.length === 0) return;
    const pts: [number, number][] = [];
    for (const p of showTrailsForPlayers) {
      for (const pt of p.trail) {
        pts.push([pt.lng, pt.lat]);
      }
    }
    if (pts.length >= 2) {
      const bounds = new maplibregl.LngLatBounds(pts[0], pts[0]);
      for (const c of pts) bounds.extend(c);
      map.fitBounds(bounds, { padding: 48, maxZoom: 16, duration: 450 });
    }
  }, [showTrailsForPlayers]);

  // Render interactive Play Zone Editor draggable handles (Circle center / Polygon corners + center move handle)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    editorMarkersRef.current.forEach((m) => m.remove());
    editorMarkersRef.current = [];

    if (!editableZone || !onZoneChange || activeZone.shape === 'off') return;

    if (activeZone.shape === 'circle') {
      const el = document.createElement('div');
      el.setAttribute('aria-label', 'Drag to move play zone center');
      el.style.cssText = 'width:40px;height:40px;cursor:grab;box-sizing:border-box;';
      el.innerHTML = `<div style="position:relative;width:40px;height:40px;border-radius:9999px;background:rgba(16,185,129,0.22);border:2.5px solid #10B981;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 16px rgba(0,0,0,0.55);box-sizing:border-box;"><div style="width:12px;height:12px;border-radius:9999px;background:#10B981;border:2px solid #08090E;box-sizing:border-box;"></div></div>`;

      const marker = new maplibregl.Marker({ element: el, draggable: true, anchor: 'center' })
        .setLngLat([activeZone.center.lng, activeZone.center.lat])
        .addTo(map);

      marker.on('dragstart', () => {
        isDraggingEditorRef.current = true;
      });
      marker.on('drag', () => {
        const pos = marker.getLngLat();
        const previewZone: ActiveZone = {
          ...activeZoneRef.current,
          center: { lat: roundCoord(pos.lat), lng: roundCoord(pos.lng) },
        };
        if (map.isStyleLoaded() && map.getSource('fk-active-zone')) {
          (map.getSource('fk-active-zone') as GeoJSONSource).setData(zoneToGeoJson(previewZone));
        }
      });
      marker.on('dragend', () => {
        const pos = marker.getLngLat();
        onZoneChangeRef.current?.({
          ...activeZoneRef.current,
          center: { lat: roundCoord(pos.lat), lng: roundCoord(pos.lng) },
        });
        window.setTimeout(() => {
          isDraggingEditorRef.current = false;
        }, 60);
      });

      editorMarkersRef.current.push(marker);
    } else if (activeZone.shape === 'polygon' && activeZone.polygon.length >= 3) {
      // 1. Numbered draggable corner handles
      activeZone.polygon.forEach((pt, idx) => {
        const el = document.createElement('div');
        el.setAttribute('aria-label', `Zone corner ${idx + 1}`);
        el.style.cssText = 'width:28px;height:28px;cursor:grab;box-sizing:border-box;';
        const inner = document.createElement('div');
        inner.style.cssText =
          'position:relative;width:28px;height:28px;border-radius:9999px;background:#08090E;border:2.5px solid #10B981;color:#F8FAFC;font-size:11px;font-weight:800;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 12px rgba(0,0,0,0.6);box-sizing:border-box;';
        inner.textContent = String(idx + 1);
        el.appendChild(inner);

        const cornerMarker = new maplibregl.Marker({ element: el, draggable: true, anchor: 'center' })
          .setLngLat([pt.lng, pt.lat])
          .addTo(map);

        cornerMarker.on('dragstart', () => {
          isDraggingEditorRef.current = true;
        });
        cornerMarker.on('drag', () => {
          const pos = cornerMarker.getLngLat();
          const draftPoly = activeZoneRef.current.polygon.map((v, i) =>
            i === idx ? { lat: roundCoord(pos.lat), lng: roundCoord(pos.lng) } : v
          );
          if (map.isStyleLoaded() && map.getSource('fk-active-zone')) {
            (map.getSource('fk-active-zone') as GeoJSONSource).setData(
              zoneToGeoJson({ ...activeZoneRef.current, polygon: draftPoly })
            );
          }
        });
        cornerMarker.on('dragend', () => {
          const pos = cornerMarker.getLngLat();
          const nextPoly = activeZoneRef.current.polygon.map((v, i) =>
            i === idx ? { lat: roundCoord(pos.lat), lng: roundCoord(pos.lng) } : v
          );
          onZoneChangeRef.current?.({
            ...activeZoneRef.current,
            polygon: nextPoly,
            center: polygonCentroid(nextPoly),
          });
          window.setTimeout(() => {
            isDraggingEditorRef.current = false;
          }, 60);
        });

        editorMarkersRef.current.push(cornerMarker);
      });

      // 2. Center Move-Whole-Zone Handle (translates entire polygon at once)
      const centroid = polygonCentroid(activeZone.polygon);
      const centerEl = document.createElement('div');
      centerEl.setAttribute('aria-label', 'Drag to move entire drawn play zone');
      centerEl.style.cssText = 'width:40px;height:40px;cursor:move;box-sizing:border-box;';
      centerEl.innerHTML = `<div style="position:relative;width:40px;height:40px;border-radius:9999px;background:rgba(11,14,23,0.92);border:2px solid #34D399;color:#34D399;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 16px rgba(0,0,0,0.65);box-sizing:border-box;"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="5 9 2 12 5 15"/><polyline points="9 5 12 2 15 5"/><polyline points="15 19 12 22 9 19"/><polyline points="19 9 22 12 19 15"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="12" y1="2" x2="12" y2="22"/></svg></div>`;

      const moveMarker = new maplibregl.Marker({ element: centerEl, draggable: true, anchor: 'center' })
        .setLngLat([centroid.lng, centroid.lat])
        .addTo(map);

      let startCenter = centroid;
      let startPoly = activeZone.polygon;

      moveMarker.on('dragstart', () => {
        isDraggingEditorRef.current = true;
        startPoly = activeZoneRef.current.polygon;
        startCenter = polygonCentroid(startPoly);
      });
      moveMarker.on('drag', () => {
        const pos = moveMarker.getLngLat();
        const dLat = pos.lat - startCenter.lat;
        const dLng = pos.lng - startCenter.lng;
        const translated = translatePolygon(startPoly, dLat, dLng);
        if (map.isStyleLoaded() && map.getSource('fk-active-zone')) {
          (map.getSource('fk-active-zone') as GeoJSONSource).setData(
            zoneToGeoJson({ ...activeZoneRef.current, polygon: translated })
          );
        }
      });
      moveMarker.on('dragend', () => {
        const pos = moveMarker.getLngLat();
        const dLat = pos.lat - startCenter.lat;
        const dLng = pos.lng - startCenter.lng;
        const translated = translatePolygon(startPoly, dLat, dLng);
        onZoneChangeRef.current?.({
          ...activeZoneRef.current,
          polygon: translated,
          center: polygonCentroid(translated),
        });
        window.setTimeout(() => {
          isDraggingEditorRef.current = false;
        }, 60);
      });

      editorMarkersRef.current.push(moveMarker);
    }
  }, [editableZone, activeZone, onZoneChange]);

  // Persistent, flicker-free Player Markers & Radar Pings (smooth setLngLat updates)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const formatAge = (pingedAt: number) => {
      const ageSec = Math.max(0, Math.round((nowMs - pingedAt) / 1000));
      return ageSec < 60
        ? `Pinged ${ageSec}s ago`
        : `Pinged ${Math.floor(ageSec / 60)}m ${ageSec % 60}s ago`;
    };

    // 1. Radar Pings (keyed by playerId; outer element has fixed 14x14px & zero CSS position/transform)
    const activePingIds = new Set<string>();
    for (const ping of pings) {
      const key = ping.playerId;
      activePingIds.add(key);
      const shortName = ping.playerName.replace(' (AI)', '');
      const sig = `${shortName}|${ping.pingedAt}`;
      const existing = pingMarkersRef.current.get(key);

      if (existing && existing.sig === sig) {
        existing.marker.setLngLat([ping.lng, ping.lat]);
      } else {
        if (existing) {
          existing.marker.remove();
        }
        const el = document.createElement('div');
        el.setAttribute('data-ping-marker', ping.playerId);
        el.style.cssText = 'width:14px;height:14px;pointer-events:none;box-sizing:border-box;';
        el.innerHTML = `
          <div style="position:relative;width:14px;height:14px;">
            <div class="fk-ping-ripple"></div>
            <div style="width:14px;height:14px;border-radius:9999px;background:#22D3EE;border:2.5px solid #08090E;box-shadow:0 0 14px rgba(34,211,238,0.85);box-sizing:border-box;"></div>
            <div style="position:absolute;top:calc(100% + 4px);left:50%;transform:translateX(-50%);padding:1px 7px;border-radius:9999px;background:rgba(8,9,14,0.88);border:1px solid rgba(34,211,238,0.45);color:#A5F3FC;font-size:10px;font-weight:700;white-space:nowrap;">${escapeHtml(
              shortName
            )} · <span data-ping-age="true">${formatAge(ping.pingedAt)}</span></div>
          </div>
        `;
        const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat([ping.lng, ping.lat])
          .addTo(map);
        pingMarkersRef.current.set(key, { marker, el, sig, pingedAt: ping.pingedAt });
      }
    }
    for (const [key, entry] of pingMarkersRef.current.entries()) {
      if (!activePingIds.has(key)) {
        entry.marker.remove();
        pingMarkersRef.current.delete(key);
      }
    }

    // 2. Visible Players (outer wrapper has fixed explicit width/height & anchor:'center'; pulses & labels live on inner child)
    const activePlayerIds = new Set<string>();
    for (const item of visibleMarkers) {
      const { player, position, isEmergencyPin, isExposedOob, isDelayed, isLastManStandingReveal } =
        item;
      activePlayerIds.add(player.id);
      const isSelf = player.id === viewerId;
      const dotSize = isSelf ? 32 : 28;
      const initial = getCallsignInitial(player.name);
      const isLmsSurvivor = Boolean(isLastManStandingReveal && player.role === 'runner');
      const isLmsHunter = Boolean(isLastManStandingReveal && player.role === 'hunter');

      const badgeColor = isEmergencyPin
        ? '#EF4444'
        : isExposedOob
        ? '#F59E0B'
        : isLmsHunter
        ? '#EF4444'
        : isLmsSurvivor
        ? '#10B981'
        : player.color || (player.role === 'hunter' ? '#EF4444' : '#10B981');
      const shortName = player.name.replace(' (AI)', '');
      const ringColor = isEmergencyPin
        ? 'rgba(239,68,68,0.75)'
        : isLmsSurvivor
        ? 'rgba(251,191,36,0.85)'
        : isLmsHunter
        ? 'rgba(239,68,68,0.78)'
        : `${badgeColor}88`;
      const borderColor = isSelf
        ? '#FFFFFF'
        : isLmsSurvivor
        ? '#FBBF24'
        : isLmsHunter
        ? '#FCA5A5'
        : '#08090E';
      const labelBorderColor = isLmsSurvivor
        ? 'rgba(251,191,36,0.55)'
        : isLmsHunter
        ? 'rgba(239,68,68,0.55)'
        : 'rgba(255,255,255,0.14)';
      const suffix = isEmergencyPin
        ? ' · SOS'
        : isExposedOob
        ? ' · OOB'
        : isDelayed
        ? ' · 1m delay'
        : isLastManStandingReveal && !isSelf
        ? player.role === 'runner'
          ? ' · SURVIVOR'
          : ' · HUNTER'
        : '';

      const sig = `${isSelf}|${shortName}|${initial}|${badgeColor}|${ringColor}|${borderColor}|${suffix}|${player.role}|${Boolean(
        isLastManStandingReveal
      )}`;
      const existing = playerMarkersRef.current.get(player.id);

      const renderPlayerMarkup = (el: HTMLDivElement) => {
        el.style.width = `${dotSize}px`;
        el.style.height = `${dotSize}px`;
        el.setAttribute('data-player-marker', player.id);
        el.setAttribute('data-player-role', player.role);
        if (isLastManStandingReveal) {
          el.setAttribute('data-lms-reveal', 'true');
        } else {
          el.removeAttribute('data-lms-reveal');
        }
        el.innerHTML = `
          <div style="position:relative;width:${dotSize}px;height:${dotSize}px;">
            <div class="fk-player-pulse" style="border:2px solid ${ringColor};background:${badgeColor}26;"></div>
            <div style="width:${dotSize}px;height:${dotSize}px;border-radius:9999px;background:${badgeColor};border:2.5px solid ${borderColor};color:#08090E;font-size:${
              isSelf ? 13 : 11
            }px;font-weight:900;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(0,0,0,0.6);box-sizing:border-box;">${escapeHtml(
              initial
            )}</div>
            <div style="position:absolute;top:calc(100% + 4px);left:50%;transform:translateX(-50%);padding:1px 7px;border-radius:9999px;background:rgba(8,9,14,0.88);border:1px solid ${labelBorderColor};color:#F8FAFC;font-size:10px;font-weight:700;white-space:nowrap;">${escapeHtml(
              isSelf ? 'You' : shortName
            )}${suffix}</div>
          </div>
        `;
      };

      if (existing) {
        existing.marker.setLngLat([position.lng, position.lat]);
        if (existing.sig !== sig) {
          renderPlayerMarkup(existing.el);
          existing.sig = sig;
        }
      } else {
        const el = document.createElement('div');
        el.style.cssText = `width:${dotSize}px;height:${dotSize}px;pointer-events:none;box-sizing:border-box;`;
        renderPlayerMarkup(el);
        const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat([position.lng, position.lat])
          .addTo(map);
        playerMarkersRef.current.set(player.id, { marker, el, sig });
      }
    }
    for (const [key, entry] of playerMarkersRef.current.entries()) {
      if (!activePlayerIds.has(key)) {
        entry.marker.remove();
        playerMarkersRef.current.delete(key);
      }
    }

    // 3. Fallback user center pin if no visibleMarkers provided and not editing
    const showFallback = visibleMarkers.length === 0 && !editableZone && !showTrailsForPlayers;
    if (showFallback) {
      const initial = getCallsignInitial(centerLabel || 'You');
      const sig = initial;
      if (fallbackMarkerRef.current) {
        fallbackMarkerRef.current.marker.setLngLat([center.lng, center.lat]);
        if (fallbackMarkerRef.current.sig !== sig) {
          fallbackMarkerRef.current.el.innerHTML = `
            <div style="position:relative;width:28px;height:28px;">
              <div class="fk-player-pulse" style="border:2px solid rgba(16,185,129,0.65);background:rgba(16,185,129,0.2);"></div>
              <div style="width:28px;height:28px;border-radius:9999px;background:#10B981;border:2.5px solid #FFFFFF;color:#08090E;font-size:12px;font-weight:900;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(0,0,0,0.6);box-sizing:border-box;">${escapeHtml(
                initial
              )}</div>
            </div>
          `;
          fallbackMarkerRef.current.sig = sig;
        }
      } else {
        const el = document.createElement('div');
        el.style.cssText = 'width:28px;height:28px;pointer-events:none;box-sizing:border-box;';
        el.innerHTML = `
          <div style="position:relative;width:28px;height:28px;">
            <div class="fk-player-pulse" style="border:2px solid rgba(16,185,129,0.65);background:rgba(16,185,129,0.2);"></div>
            <div style="width:28px;height:28px;border-radius:9999px;background:#10B981;border:2.5px solid #FFFFFF;color:#08090E;font-size:12px;font-weight:900;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(0,0,0,0.6);box-sizing:border-box;">${escapeHtml(
              initial
            )}</div>
          </div>
        `;
        const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat([center.lng, center.lat])
          .addTo(map);
        fallbackMarkerRef.current = { marker, el, sig };
      }
    } else if (fallbackMarkerRef.current) {
      fallbackMarkerRef.current.marker.remove();
      fallbackMarkerRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleMarkers, pings, viewerId, editableZone, centerLabel, center.lat, center.lng, showTrailsForPlayers]);

  // Lightweight in-place ping age text updater (zero marker teardown)
  useEffect(() => {
    for (const entry of pingMarkersRef.current.values()) {
      const ageEl = entry.el.querySelector('[data-ping-age="true"]');
      if (ageEl) {
        const ageSec = Math.max(0, Math.round((nowMs - entry.pingedAt) / 1000));
        ageEl.textContent =
          ageSec < 60
            ? `Pinged ${ageSec}s ago`
            : `Pinged ${Math.floor(ageSec / 60)}m ${ageSec % 60}s ago`;
      }
    }
  }, [nowMs, pings]);

  return (
    <div
      data-testid="tactical-map"
      data-map-engine="maplibre"
      data-map-theme={mapTheme}
      className={`fk-map-${mapTheme} relative overflow-hidden ${className}`}
    >
      <div ref={containerRef} className="w-full h-full" />
    </div>
  );
};

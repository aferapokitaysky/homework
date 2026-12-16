"use client";

import { AttributionControl, GeoJSONSource, Map as MapLibreMap, Marker, NavigationControl, setWorkerUrl } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import type { LocalEvent } from "@/lib/events";
import { toEventFeatureCollection } from "./eventMapData";

type EventMapProps = {
  events: LocalEvent[];
  onPick?: (point:[number,number])=>void;
  point?: [number,number]|null;
  center?: [number,number];
  selectedId: string | null;
  reducedMotion?: boolean;
  mapLabel?: string;
  mapDescription?: string;
  onSelect: (eventId: string) => void;
  onBoundsChange: (bbox: string) => void;
  onUnavailable: () => void;
};

const styleUrl = process.env.NEXT_PUBLIC_MAP_STYLE_URL || "https://tiles.openfreemap.org/styles/liberty";
const buildingsSourceUrl = process.env.NEXT_PUBLIC_MAP_BUILDINGS_SOURCE_URL || "https://tiles.openfreemap.org/planet";
const buildingsSourceLayer = process.env.NEXT_PUBLIC_MAP_BUILDINGS_SOURCE_LAYER || "building";
const eventsSourceId = "poruch-events";
const clustersLayerId = "poruch-event-clusters";
const clusterCountLayerId = "poruch-event-cluster-count";
const eventHaloLayerId = "poruch-event-halo";
const eventsLayerId = "poruch-event-points";
const eventCoreLayerId = "poruch-event-core";

setWorkerUrl("/maplibre-gl-worker.mjs");

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function EventMap({ point,onPick,center,events, selectedId, reducedMotion = false, mapLabel = "Карта событий", mapDescription = "Маркеры объединяются в кластеры. Выбрать отдельное событие с клавиатуры можно в списке мероприятий рядом с картой.", onSelect, onBoundsChange, onUnavailable }: EventMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const initialCenter = useRef<[number,number]>(point??center??[30.5234,50.4501]);
  const eventsRef = useRef(events);
  eventsRef.current = events;
  const pickRef=useRef(onPick);
  useEffect(()=>{pickRef.current=onPick},[onPick]);
  const mapRef = useRef<MapLibreMap | null>(null);
  const selectedEventIdRef = useRef<string | null>(null);
  const onUnavailableRef = useRef(onUnavailable);
  const onSelectRef = useRef(onSelect);
  const onBoundsChangeRef = useRef(onBoundsChange);
  const reducedMotionRef = useRef(reducedMotion);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    onUnavailableRef.current = onUnavailable;
    onSelectRef.current = onSelect;
    onBoundsChangeRef.current = onBoundsChange;
  }, [onBoundsChange, onSelect, onUnavailable]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    if (!containerRef.current) return;

    const canvas = document.createElement("canvas");
    let context: WebGL2RenderingContext | null = null;
    try {
      context = canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: true });
    } catch {
      context = null;
    }
    context?.getExtension("WEBGL_lose_context")?.loseContext();

    if (!context) {
      onUnavailableRef.current();
      return;
    }

    const map = new MapLibreMap({
      container: containerRef.current,
      style: styleUrl,
      center: initialCenter.current,
      zoom: 12.4,
      minZoom: 9,
      maxZoom: 19,
      attributionControl: false,
      pitchWithRotate: false,
      dragRotate: false,
    });
    mapRef.current = map;
    let unavailable = false;
    let loadTimeout = 0;
    const markUnavailable = () => {
      if (unavailable) return;
      unavailable = true;
      window.clearTimeout(loadTimeout);
      onUnavailableRef.current();
    };
    map.on("click", (event) => {
      const interactiveLayers = [clustersLayerId, eventsLayerId].filter((id) => map.getLayer(id));
      if (interactiveLayers.length && map.queryRenderedFeatures(event.point, { layers: interactiveLayers }).length) return;
      pickRef.current?.([event.lngLat.lng, event.lngLat.lat]);
    });
    const resize=new ResizeObserver(()=>map.resize());
    resize.observe(containerRef.current);
    map.addControl(new NavigationControl({ showCompass: false }), "bottom-right");
    map.addControl(new AttributionControl({ compact: true }), "bottom-left");
    loadTimeout = window.setTimeout(markUnavailable, 15000);

    const setBuildingVisibility = () => {
      const zoom = map.getZoom();
      if (!map.getSource("poruch-buildings")) {
        map.addSource("poruch-buildings", {
          type: "vector",
          url: buildingsSourceUrl,
        });
      }

      if (!map.getLayer("poruch-building-extrusion")) {
        map.addLayer({
          id: "poruch-building-extrusion",
          type: "fill-extrusion",
          source: "poruch-buildings",
          "source-layer": buildingsSourceLayer,
          minzoom: 15,
          filter: ["!", ["has", "hide_3d"]],
          paint: {
            "fill-extrusion-color": "#d7d4ce",
            "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 15, 0, 16, ["coalesce", ["get", "render_height"], 8]],
            "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
            "fill-extrusion-opacity": 0.82,
          },
        });
      }

      if (zoom >= 15 && map.getPitch() < 35) {
        if (reducedMotionRef.current || prefersReducedMotion()) map.setPitch(48);
        else map.easeTo({ pitch: 48, duration: 320 });
      }
      if (zoom < 14.6 && map.getPitch() > 0) {
        if (reducedMotionRef.current || prefersReducedMotion()) map.setPitch(0);
        else map.easeTo({ pitch: 0, duration: 240 });
      }
    };

    map.on("load", () => {
      window.clearTimeout(loadTimeout);
      map.addSource(eventsSourceId, {
        type: "geojson",
        data: toEventFeatureCollection(events),
        cluster: true,
        clusterRadius: 48,
        clusterMaxZoom: 13,
        promoteId: "eventId",
      });
      map.addLayer({
        id: clustersLayerId,
        type: "circle",
        source: eventsSourceId,
        filter: ["has", "point_count"],
        paint: {
          "circle-color": ["step", ["get", "point_count"], "#ff7548", 25, "#c9f36b", 100, "#242821"],
          "circle-radius": ["step", ["get", "point_count"], 18, 25, 22, 100, 27],
          "circle-stroke-color": "#fffefa",
          "circle-stroke-width": 3,
        },
      });
      map.addLayer({
        id: clusterCountLayerId,
        type: "symbol",
        source: eventsSourceId,
        filter: ["has", "point_count"],
        layout: {
          "text-field": ["get", "point_count_abbreviated"],
          "text-font": ["Open Sans Bold", "Arial Unicode MS Bold"],
          "text-size": 13,
        },
        paint: { "text-color": ["case", [">=", ["get", "point_count"], 100], "#edece5", "#242821"] },
      });
      map.addLayer({
        id: eventHaloLayerId,
        type: "circle",
        source: eventsSourceId,
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-color": ["case", ["boolean", ["feature-state", "selected"], false], "#242821", ["match", ["get", "category"], "Музыка", "#ff7548", "Спорт", "#c9f36b", "IT", "#b9b4e7", "Еда", "#ff7548", "Искусство", "#b9b4e7", "Вечеринки", "#ff7548", "Фестивали", "#c9f36b", "Встречи", "#c9f36b", "#242821"]],
          "circle-radius": ["case", ["boolean", ["feature-state", "selected"], false], 19, 12],
          "circle-blur": 0.6,
          "circle-opacity": ["case", ["boolean", ["feature-state", "selected"], false], 0.3, 0.13],
          "circle-radius-transition": { duration: 220, delay: 0 },
          "circle-opacity-transition": { duration: 220, delay: 0 },
        },
      });
      map.addLayer({
        id: eventsLayerId,
        type: "circle",
        source: eventsSourceId,
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-color": ["case", ["boolean", ["feature-state", "selected"], false], "#242821", ["match", ["get", "category"], "Музыка", "#ff7548", "Спорт", "#c9f36b", "IT", "#b9b4e7", "Еда", "#ff7548", "Искусство", "#b9b4e7", "Вечеринки", "#ff7548", "Фестивали", "#c9f36b", "Встречи", "#c9f36b", "#242821"]],
          "circle-radius": ["case", ["boolean", ["feature-state", "selected"], false], 10, 7],
          "circle-stroke-color": "#fffefa",
          "circle-stroke-width": ["case", ["boolean", ["feature-state", "selected"], false], 3, 2],
          "circle-radius-transition": { duration: 180, delay: 0 },
          "circle-stroke-width-transition": { duration: 180, delay: 0 },
        },
      });
      map.addLayer({
        id: eventCoreLayerId,
        type: "circle",
        source: eventsSourceId,
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-radius": ["case", ["boolean", ["feature-state", "selected"], false], 2.7, 2],
          "circle-color": ["case", ["boolean", ["feature-state", "selected"], false], "#c9f36b", "#242821"],
          "circle-opacity": 0.94,
          "circle-radius-transition": { duration: 180, delay: 0 },
        },
      });
      map.on("click", clustersLayerId, (event) => {
        const feature = event.features?.[0];
        const clusterId = feature?.properties?.cluster_id;
        const coordinates = feature?.geometry.type === "Point" ? feature.geometry.coordinates : null;
        const source = map.getSource(eventsSourceId);
        if (typeof clusterId !== "number" || !coordinates || !(source instanceof GeoJSONSource)) return;

        void source.getClusterExpansionZoom(clusterId).then((zoom) => {
          const camera = { center: [coordinates[0], coordinates[1]] as [number, number], zoom };
          if (reducedMotionRef.current || prefersReducedMotion()) map.jumpTo(camera);
          else map.easeTo({ ...camera, duration: 300 });
        }).catch(() => {
          const camera = { center: [coordinates[0], coordinates[1]] as [number, number], zoom: map.getZoom() + 1 };
          if (reducedMotionRef.current || prefersReducedMotion()) map.jumpTo(camera);
          else map.easeTo({ ...camera, duration: 220 });
        });
      });
      map.on("click", eventsLayerId, (event) => {
        const eventId = event.features?.[0]?.properties?.eventId;
        if (typeof eventId === "string") onSelectRef.current(eventId);
      });
      map.on("mouseenter", clustersLayerId, () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", clustersLayerId, () => { map.getCanvas().style.cursor = ""; });
      map.on("mouseenter", eventsLayerId, () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", eventsLayerId, () => { map.getCanvas().style.cursor = ""; });
      setLoaded(true);
      setBuildingVisibility();
      map.moveLayer(clustersLayerId);
      map.moveLayer(clusterCountLayerId);
      map.moveLayer(eventHaloLayerId);
      map.moveLayer(eventsLayerId);
      map.moveLayer(eventCoreLayerId);
      const bounds = map.getBounds();
      onBoundsChangeRef.current([bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()].join(","));
    });
    map.on("moveend", () => {
      const bounds = map.getBounds();
      onBoundsChangeRef.current([bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()].join(","));
    });
    map.on("zoomend", setBuildingVisibility);
    map.on("error", () => {
      if (!map.getStyle()) markUnavailable();
    });
    map.on("webglcontextlost", markUnavailable);

    return () => {
      window.clearTimeout(loadTimeout);
      resize.disconnect();map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;

    const source = map.getSource(eventsSourceId);
    if (!(source instanceof GeoJSONSource)) return;
    source.setData(toEventFeatureCollection(events));
  }, [events, loaded]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;

    const previousId = selectedEventIdRef.current;
    if (previousId && previousId !== selectedId) {
      map.removeFeatureState({ source: eventsSourceId, id: previousId }, "selected");
    }
    if (selectedId) {
      map.setFeatureState({ source: eventsSourceId, id: selectedId }, { selected: true });
      const selectedEvent = events.find((event) => event.id === selectedId);
      if (selectedEvent && previousId !== selectedId) {
        const camera = {
          center: [selectedEvent.longitude, selectedEvent.latitude] as [number, number],
          zoom: Math.max(map.getZoom(), 14),
        };
        if (reducedMotionRef.current || prefersReducedMotion()) map.jumpTo(camera);
        else map.flyTo({ ...camera, duration: 320 });
      }
    }
    selectedEventIdRef.current = selectedId;
  }, [events, loaded, selectedId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded || !selectedId) return;

    const event = eventsRef.current.find((item) => item.id === selectedId);
    if (!event) return;

    const markerElement = document.createElement("button");
    markerElement.type = "button";
    markerElement.className = "event-map-marker";
    markerElement.style.setProperty("--marker-color", markerColor(event.category));
    markerElement.style.setProperty("--marker-center-color", "#c9f36b");
    markerElement.setAttribute("aria-label", `Выбрано: ${event.title}`);
    markerElement.title = event.title;
    const markerCenter = document.createElement("span");
    markerCenter.setAttribute("aria-hidden", "true");
    markerElement.append(markerCenter);

    const selectEvent = () => onSelectRef.current(event.id);
    markerElement.addEventListener("click", selectEvent);
    const marker = new Marker({ element: markerElement, anchor: "bottom" })
      .setLngLat([event.longitude, event.latitude])
      .addTo(map);

    return () => {
      markerElement.removeEventListener("click", selectEvent);
      marker.remove();
    };
  }, [loaded, selectedId]);

  useEffect(()=>{
 const map=mapRef.current;if(!map||!point)return;
 const marker=new Marker({color:"#ed4936"}).setLngLat(point).addTo(map);
 return ()=>{marker.remove()}
 },[point,loaded]);
 useEffect(()=>{
  if (!center || !mapRef.current) return;
  const camera = { center, zoom: 12.5 };
  if (reducedMotionRef.current || prefersReducedMotion()) mapRef.current.jumpTo(camera);
  else mapRef.current.flyTo({ ...camera, duration: 350 });
 },[center]);
 return <>
  <div ref={containerRef} className="map-canvas" role="region" aria-label={mapLabel} aria-describedby="event-map-help" aria-busy={!loaded} />
  <span id="event-map-help" className="sr-only">{mapDescription}</span>
 </>;
}

function markerColor(category: LocalEvent["category"]): string {
  const colors: Partial<Record<LocalEvent["category"], string>> = {
    Музыка: "#ff7548",
    Спорт: "#c9f36b",
    IT: "#b9b4e7",
    Еда: "#ff7548",
    Искусство: "#b9b4e7",
    Вечеринки: "#ff7548",
    Фестивали: "#c9f36b",
    Встречи: "#c9f36b",
    Другое: "#b9b4e7",
  };
  return colors[category] ?? "#b9b4e7";
}

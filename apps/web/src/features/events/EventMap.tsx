"use client";

import { AttributionControl, GeoJSONSource, Map as MapLibreMap, Marker, NavigationControl, setWorkerUrl } from "maplibre-gl";
import { memo, useEffect, useRef, useState } from "react";
import type { LocalEvent } from "@/lib/events";
import { eventMarkerFilter, toEventFeatureCollection } from "./eventMapData";
import { createPickedMarkerElement } from "./mapMarkerArt";
import { removeExtrusionLayers } from "./mapStyle";
import { getExplorerCameraOffset } from "./mapCameraOffset";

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
  onLocation?: (coordinates: [number, number]) => void;
  onUnavailable: () => void;
};

const styleUrl = process.env.NEXT_PUBLIC_MAP_STYLE_URL || "https://tiles.openfreemap.org/styles/liberty";
const eventsSourceId = "poruch-events";
const clustersLayerId = "poruch-event-clusters";
const clusterCountLayerId = "poruch-event-cluster-count";
const mascotMarkerLayerId = "poruch-event-mascot-markers";
const selectedMarkerLayerId = "poruch-event-selected-marker";
const eventHaloLayerId = "poruch-event-halo";
const eventsLayerId = "poruch-event-points";
const eventCoreLayerId = "poruch-event-core";

setWorkerUrl("/maplibre-gl-worker.mjs");

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export const EventMap = memo(function EventMap({ point,onPick,center,events, selectedId, reducedMotion = false, mapLabel = "Карта событий", mapDescription = "Маркеры объединяются в кластеры. Выбрать отдельное событие с клавиатуры можно в списке мероприятий рядом с картой.", onSelect, onUnavailable, onLocation }: EventMapProps) {
  const centerLongitude = center?.[0];
  const centerLatitude = center?.[1];
  const containerRef = useRef<HTMLDivElement>(null);
  const initialCenter = useRef<[number,number]>(point??center??[30.5234,50.4501]);
  const pickRef=useRef(onPick);
  useEffect(()=>{pickRef.current=onPick},[onPick]);
  const mapRef = useRef<MapLibreMap | null>(null);
  const selectedEventIdRef = useRef<string | null>(null);
  const onUnavailableRef = useRef(onUnavailable);
  const onSelectRef = useRef(onSelect);
  const onLocationRef = useRef(onLocation);
  useEffect(() => { onLocationRef.current = onLocation; }, [onLocation]);
  const reducedMotionRef = useRef(reducedMotion);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    onUnavailableRef.current = onUnavailable;
    onSelectRef.current = onSelect;
  }, [onSelect, onUnavailable]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    if (!containerRef.current) return;

    const canvas = document.createElement("canvas");
    let context: WebGL2RenderingContext | null = null;
    try {
      context = canvas.getContext("webgl2");
    } catch {
      context = null;
    }
    context?.getExtension("WEBGL_lose_context")?.loseContext();

    if (!context) {
      onUnavailableRef.current();
      return;
    }

    let map: MapLibreMap;
    try {
      map = new MapLibreMap({
        container: containerRef.current,
        style: styleUrl,
        center: initialCenter.current,
        zoom: 12.4,
        minZoom: 9,
        maxZoom: 19,
        attributionControl: false,
        maplibreLogo: false,
        pitchWithRotate: false,
        dragRotate: false,
      });
    } catch {
      onUnavailableRef.current();
      return;
    }
    mapRef.current = map;
    let unavailable = false;
    let disposed = false;
    let loadTimeout = 0;
    let currentLocationMarker: Marker | null = null;
    const locationButton = document.createElement("button");
    locationButton.type = "button";
    locationButton.className = "map-location-button";
    locationButton.setAttribute("aria-label", "Показать моё местоположение");
    locationButton.title = "Показать моё местоположение";
    const locationImage = document.createElement("img");
    locationImage.src = "/brand/mascots/map-markers/current-location.png";
    locationImage.alt = "";
    locationImage.setAttribute("aria-hidden", "true");
    locationButton.append(locationImage);
    const locationControlElement = document.createElement("div");
    locationControlElement.className = "maplibregl-ctrl map-location-control";
    locationControlElement.append(locationButton);
    const locationStatus = document.createElement("div");
    locationStatus.className = "map-location-status";
    const locationMessage = document.createElement("span");
    locationMessage.setAttribute("role", "status");
    const dismissLocation = document.createElement("button");
    dismissLocation.type = "button";
    dismissLocation.className = "map-location-dismiss";
    dismissLocation.setAttribute("aria-label", "Закрыть сообщение о местоположении");
    dismissLocation.textContent = "×";
    locationStatus.append(locationMessage, dismissLocation);
    locationStatus.hidden = true;
    locationControlElement.append(locationStatus);
    const showLocationStatus = (message: string) => {
      locationMessage.textContent = message;
      locationStatus.hidden = !message;
    };
    const dismissLocationStatus = () => {
      showLocationStatus("");
      locationButton.focus({ preventScroll: true });
    };
    dismissLocation.addEventListener("click", dismissLocationStatus);
    const locateUser = () => {
      showLocationStatus("");
      if (!navigator.geolocation) {
        locationButton.title = "Геолокация не поддерживается этим браузером";
        locationButton.setAttribute("aria-label", locationButton.title);
        showLocationStatus(locationButton.title);
        return;
      }
      locationButton.disabled = true;
      locationButton.title = "Определяем местоположение…";
      locationButton.setAttribute("aria-label", locationButton.title);
      navigator.geolocation.getCurrentPosition((position) => {
        if (disposed) return;
        const coordinates: [number, number] = [position.coords.longitude, position.coords.latitude];
        onLocationRef.current?.(coordinates);
        const markerElement = document.createElement("span");
        markerElement.className = "map-current-location-marker";
        markerElement.setAttribute("aria-hidden", "true");
        const markerArt = document.createElement("img");
        markerArt.src = locationImage.src;
        markerArt.alt = "";
        markerElement.append(markerArt);
        currentLocationMarker?.remove();
        currentLocationMarker = new Marker({ element: markerElement, anchor: "center" }).setLngLat(coordinates).addTo(map);
        const camera = { center: coordinates, zoom: Math.max(map.getZoom(), 15), offset: getExplorerCameraOffset(containerRef.current) };
        if (reducedMotionRef.current || prefersReducedMotion()) map.jumpTo(camera);
        else map.flyTo({ ...camera, duration: 360 });
        locationButton.disabled = false;
        locationButton.title = "Моё местоположение на карте";
        locationButton.setAttribute("aria-label", locationButton.title);
      }, (error) => {
        if (disposed) return;
        locationButton.disabled = false;
        locationButton.title = error.code === 1
          ? "Разрешите геолокацию в настройках браузера и повторите попытку."
          : "Не удалось определить местоположение. Повторите попытку.";
        locationButton.setAttribute("aria-label", locationButton.title);
        showLocationStatus(locationButton.title);
      }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 });
    };
    locationButton.addEventListener("click", locateUser);
    const locationControl = {
      onAdd: () => locationControlElement,
      onRemove: () => {
        locationButton.removeEventListener("click", locateUser);
        dismissLocation.removeEventListener("click", dismissLocationStatus);
        currentLocationMarker?.remove();
      },
    };
    map.addControl(locationControl, "bottom-right");
    const markUnavailable = () => {
      if (unavailable || disposed) return;
      unavailable = true;
      window.clearTimeout(loadTimeout);
      onUnavailableRef.current();
    };
    map.on("click", (event) => {
      const interactiveLayers = [clustersLayerId, eventsLayerId, mascotMarkerLayerId].filter((id) => map.getLayer(id));
      if (interactiveLayers.length && map.queryRenderedFeatures(event.point, { layers: interactiveLayers }).length) return;
      pickRef.current?.([event.lngLat.lng, event.lngLat.lat]);
    });
    const resize = new ResizeObserver(([entry]) => {
      // Скрытая карта в режиме списка не должна менять границы выдачи.
      if (entry && entry.contentRect.width > 0 && entry.contentRect.height > 0) map.resize();
    });
    resize.observe(containerRef.current);
    map.addControl(new NavigationControl({ showCompass: false }), "bottom-right");
    const attribution = new AttributionControl({ compact: true });
    map.addControl(attribution, "bottom-left");
    // MapLibre открывает компактную атрибуцию при создании; оставляем источники за кнопкой.
    const attributionControl = map.getContainer().querySelector<HTMLDetailsElement>(".maplibregl-ctrl-attrib");
    if (attributionControl?.classList.contains("maplibregl-compact-show")) {
      attributionControl.classList.remove("maplibregl-compact-show");
      attributionControl.open = false;
    }
    loadTimeout = window.setTimeout(markUnavailable, 15000);

    // Слои можно добавить после загрузки стиля, не дожидаясь всех тайлов и шрифтов.
    map.once("style.load", () => {
      if (disposed || unavailable) return;
      removeExtrusionLayers(map);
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
          "circle-radius": ["case", ["boolean", ["feature-state", "selected"], false], 30, 12],
          "circle-stroke-color": "#242821",
          "circle-stroke-width": ["case", ["boolean", ["feature-state", "selected"], false], 2, 0],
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
      void Promise.all([
        map.loadImage("/brand/mascots/map-markers/lime-pin.png"),
        map.loadImage("/brand/mascots/map-markers/orange-pin.png"),
      ]).then(([limeImage, orangeImage]) => {
        if (mapRef.current !== map || !map.getSource(eventsSourceId)) return;
        // У исходников разные пропорции. Одинаковая высота сохраняет читаемость обоих маячков.
        const markerHeight = 44;
        if (!map.hasImage("poruch-lime-pin")) map.addImage("poruch-lime-pin", limeImage.data, { pixelRatio: limeImage.data.height / markerHeight });
        if (!map.hasImage("poruch-orange-pin")) map.addImage("poruch-orange-pin", orangeImage.data, { pixelRatio: orangeImage.data.height / markerHeight });
        map.addLayer({
          id: mascotMarkerLayerId,
          type: "symbol",
          source: eventsSourceId,
          filter: eventMarkerFilter(selectedEventIdRef.current, false),
          layout: {
            "icon-image": ["match", ["get", "markerVariant"], "orange", "poruch-orange-pin", "poruch-lime-pin"],
            "icon-anchor": "bottom",
            "icon-size": ["interpolate", ["linear"], ["zoom"], 9, 0.75, 13, 1, 16, 1.15],
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
          },
        });
        map.moveLayer(mascotMarkerLayerId);
        map.addLayer({
          id: selectedMarkerLayerId,
          type: "symbol",
          source: eventsSourceId,
          filter: eventMarkerFilter(selectedEventIdRef.current, true),
          layout: {
            "icon-image": ["match", ["get", "markerVariant"], "orange", "poruch-orange-pin", "poruch-lime-pin"],
            "icon-anchor": "bottom",
            "icon-size": ["interpolate", ["linear"], ["zoom"], 9, 1, 13, 1.3, 16, 1.45],
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
          },
        });
        map.on("click", selectedMarkerLayerId, (event) => {
          const eventId = event.features?.[0]?.properties?.eventId;
          if (typeof eventId === "string") onSelectRef.current(eventId);
        });
        map.on("mouseenter", selectedMarkerLayerId, () => { map.getCanvas().style.cursor = "pointer"; });
        map.on("mouseleave", selectedMarkerLayerId, () => { map.getCanvas().style.cursor = ""; });
        map.setPaintProperty(eventHaloLayerId, "circle-opacity", ["case", ["boolean", ["feature-state", "selected"], false], 0.4, 0]);
        map.setLayoutProperty(eventsLayerId, "visibility", "none");
        map.setLayoutProperty(eventCoreLayerId, "visibility", "none");
        map.on("click", mascotMarkerLayerId, (event) => {
          const eventId = event.features?.[0]?.properties?.eventId;
          if (typeof eventId === "string") onSelectRef.current(eventId);
        });
        map.on("mouseenter", mascotMarkerLayerId, () => { map.getCanvas().style.cursor = "pointer"; });
        map.on("mouseleave", mascotMarkerLayerId, () => { map.getCanvas().style.cursor = ""; });
      }).catch(() => {
        // Слой круговых меток остаётся резервным, если локальные изображения не загрузились.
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
      map.moveLayer(clustersLayerId);
      map.moveLayer(clusterCountLayerId);
      map.moveLayer(eventHaloLayerId);
      map.moveLayer(eventsLayerId);
      map.moveLayer(eventCoreLayerId);
    });
    map.on("error", () => {
      if (!map.getStyle()) markUnavailable();
    });
    map.on("webglcontextlost", markUnavailable);

    return () => {
      window.clearTimeout(loadTimeout);
      disposed = true;
      resize.disconnect();
      map.remove();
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
    if (map.getLayer(selectedMarkerLayerId)) {
      map.setFilter(selectedMarkerLayerId, eventMarkerFilter(selectedId, true));
      map.setFilter(mascotMarkerLayerId, eventMarkerFilter(selectedId, false));
    }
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
          offset: getExplorerCameraOffset(containerRef.current),
        };
        if (reducedMotionRef.current || prefersReducedMotion()) map.jumpTo(camera);
        else map.flyTo({ ...camera, duration: 320 });
      }
    }
    selectedEventIdRef.current = selectedId;
  }, [events, loaded, selectedId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !point) return;

    const marker = new Marker({ element: createPickedMarkerElement(), anchor: "bottom" }).setLngLat(point).addTo(map);
    return () => { marker.remove(); };
  }, [point, loaded]);
 useEffect(()=>{
  if (centerLongitude === undefined || centerLatitude === undefined || !mapRef.current) return;
  const camera = { center: [centerLongitude, centerLatitude] as [number, number], zoom: 12.5 };
  if (reducedMotionRef.current || prefersReducedMotion()) mapRef.current.jumpTo(camera);
  else mapRef.current.flyTo({ ...camera, duration: 350 });
 },[centerLongitude, centerLatitude]);
 return <>
  <div ref={containerRef} className="map-canvas" role="region" aria-label={mapLabel} aria-describedby="event-map-help" aria-busy={!loaded} />
  <span id="event-map-help" className="sr-only">{mapDescription}</span>
 </>;
});

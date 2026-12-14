"use client";

import { AttributionControl, Map as MapLibreMap, Marker, NavigationControl, setWorkerUrl } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import type { LocalEvent } from "@/lib/events";

type EventMapProps = {
  events: LocalEvent[];
  onPick?: (point:[number,number])=>void;
  point?: [number,number]|null;
  center?: [number,number];
  selectedId: string | null;
  onSelect: (eventId: string) => void;
  onBoundsChange: (bbox: string) => void;
  onUnavailable: () => void;
};

const styleUrl = process.env.NEXT_PUBLIC_MAP_STYLE_URL || "https://tiles.openfreemap.org/styles/liberty";
const buildingsSourceUrl = process.env.NEXT_PUBLIC_MAP_BUILDINGS_SOURCE_URL || "https://tiles.openfreemap.org/planet";
const buildingsSourceLayer = process.env.NEXT_PUBLIC_MAP_BUILDINGS_SOURCE_LAYER || "building";

setWorkerUrl("/maplibre-gl-worker.mjs");

export function EventMap({ point,onPick,center,events, selectedId, onSelect, onBoundsChange, onUnavailable }: EventMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const initialCenter = useRef<[number,number]>(point??center??[30.5234,50.4501]);
  const pickRef=useRef(onPick);
  useEffect(()=>{pickRef.current=onPick},[onPick]);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const onUnavailableRef = useRef(onUnavailable);
  const onSelectRef = useRef(onSelect);
  const onBoundsChangeRef = useRef(onBoundsChange);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    onUnavailableRef.current = onUnavailable;
    onSelectRef.current = onSelect;
    onBoundsChangeRef.current = onBoundsChange;
  }, [onBoundsChange, onSelect, onUnavailable]);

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
    map.on("click",e=>pickRef.current?.([e.lngLat.lng,e.lngLat.lat]));
    const resize=new ResizeObserver(()=>map.resize());
    resize.observe(containerRef.current);
    map.addControl(new NavigationControl({ showCompass: false }), "bottom-right");
    map.addControl(new AttributionControl({ compact: true }), "bottom-left");
    const loadTimeout = window.setTimeout(() => onUnavailableRef.current(), 15000);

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

      if (zoom >= 15 && map.getPitch() < 35) map.easeTo({ pitch: 48, duration: 500 });
      if (zoom < 14.6 && map.getPitch() > 0) map.easeTo({ pitch: 0, duration: 350 });
    };

    map.on("load", () => {
      window.clearTimeout(loadTimeout);
      setLoaded(true);
      setBuildingVisibility();
      const bounds = map.getBounds();
      onBoundsChangeRef.current([bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()].join(","));
    });
    map.on("moveend", () => {
      const bounds = map.getBounds();
      onBoundsChangeRef.current([bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()].join(","));
    });
    map.on("zoomend", setBuildingVisibility);
    map.on("error", () => {
      if (!map.getStyle()) onUnavailableRef.current();
    });

    return () => {
      markersRef.current.forEach((marker) => marker.remove());
      markersRef.current = [];
      window.clearTimeout(loadTimeout);
      resize.disconnect();map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;

    markersRef.current.forEach((marker) => marker.remove());
    markersRef.current = events.map((event,index) => {
      const element = document.createElement("button");
      element.type = "button";
      element.className = `map-pin${selectedId === event.id ? " map-pin--selected" : ""}`;
      element.setAttribute("aria-label", event.title);
      const label = document.createElement("span");
      label.textContent = String(index + 1);
      element.append(label);
      element.addEventListener("click", () => onSelectRef.current(event.id));

      return new Marker({ element, anchor: "bottom" })
        .setLngLat([event.longitude, event.latitude])
        .addTo(map);
    });
  }, [events, loaded, selectedId]);

  useEffect(()=>{
 const map=mapRef.current;if(!map||!point)return;
 const marker=new Marker({color:"#ed4936"}).setLngLat(point).addTo(map);
 return ()=>{marker.remove()}
 },[point,loaded]);
 useEffect(()=>{if(center)mapRef.current?.flyTo({center,zoom:12.5,duration:450})},[center]);
 return <div ref={containerRef} className="map-canvas" role="region" aria-label="Карта событий" aria-busy={!loaded} />;
}

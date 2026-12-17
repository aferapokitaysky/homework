"use client";

import { useEffect, useRef } from "react";
import Image, { type ImageProps } from "next/image";
import motion from "./IllustrationMotion.module.css";
import { illustrationMotion } from "./illustrationMotion";

export function AnimatedIllustration({ gesture = false, ...props }: Omit<ImageProps, "className"> & { gesture?: boolean }) {
  const frame = useRef<HTMLSpanElement>(null);
  const scene = typeof props.src === "string" ? illustrationMotion(props.src) : undefined;

  useEffect(() => {
    const element = frame.current;
    if (!element || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry) element.dataset.visible = String(entry.isIntersecting);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return <span ref={frame} className={motion.illustrationFrame} data-motion={scene}>
    <Image {...props} className={gesture ? `${motion.illustration} ${motion.gesture}` : motion.illustration} />
    {scene === "reviews" && <svg className={motion.reviewSparkles} viewBox="0 0 100 80" aria-hidden="true">
      <path d="M15 18l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" />
      <path d="M84 12l1.5 4 4.5 2-4.5 1.5-1.5 4.5-2-4.5-4-1.5 4-2z" />
      <circle cx="90" cy="40" r="2" />
    </svg>}
  </span>;
}

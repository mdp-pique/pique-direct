"use client";

import Image from "next/image";
import { useRef, useState } from "react";

// A home's top photos on its card (Katrina 12-01): swipe on phones, arrows on
// hover with a mouse. Plain scroll-snap underneath, so it works without JS.
export function CardPhotos({ images, alt, priority = false }: { images: string[]; alt: string; priority?: boolean }) {
  const strip = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const go = (e: React.MouseEvent, step: number) => {
    e.preventDefault();
    e.stopPropagation();
    const el = strip.current;
    if (!el) return;
    const next = Math.max(0, Math.min(images.length - 1, index + step));
    el.scrollTo({ left: next * el.clientWidth, behavior: "smooth" });
  };
  return (
    <>
      <div
        ref={strip}
        onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
        className="absolute inset-0 flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {images.map((src, i) => (
          <div key={src} className="relative h-full w-full shrink-0 snap-start">
            <Image
              src={src}
              alt={i === 0 ? alt : `${alt}, photo ${i + 1}`}
              fill
              priority={priority && i === 0}
              loading={i === 0 && priority ? undefined : "lazy"}
              sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
              className="object-cover"
            />
          </div>
        ))}
      </div>
      {images.length > 1 && (
        <>
          <button
            type="button"
            aria-label="Previous photo"
            onClick={(e) => go(e, -1)}
            disabled={index === 0}
            className="absolute left-2 top-1/2 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-[#17140f] opacity-0 shadow transition group-hover:opacity-100 disabled:invisible sm:flex"
          >
            ‹
          </button>
          <button
            type="button"
            aria-label="Next photo"
            onClick={(e) => go(e, 1)}
            disabled={index === images.length - 1}
            className="absolute right-2 top-1/2 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-[#17140f] opacity-0 shadow transition group-hover:opacity-100 disabled:invisible sm:flex"
          >
            ›
          </button>
          <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center gap-1.5">
            {images.map((src, i) => (
              <span key={src} className={`h-1.5 w-1.5 rounded-full ${i === index ? "bg-white" : "bg-white/55"}`} />
            ))}
          </div>
        </>
      )}
    </>
  );
}

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { THEME, STATIC_BASE_URL } from "../app/constants";
import { optimizedSrc } from "../lib/img";
import { usePublicSettings, type HomepageBanner } from "../lib/usePublicSettings";

const ROTATE_MS = 5000;

const mediaUrl = (u: string) => (/^https?:\/\//i.test(u) ? u : `${STATIC_BASE_URL}${u.startsWith("/") ? "" : "/"}${u}`);

function Slide({ banner, active }: { banner: HomepageBanner; active: boolean }) {
  const media =
    banner.type === "video" ? (
      <video src={mediaUrl(banner.url)} autoPlay muted loop playsInline className="w-full h-full object-cover" />
    ) : (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={mediaUrl(banner.url)} alt={banner.alt || "RKM Jewellers"} className="w-full h-full object-cover" />
    );
  const cls = `absolute inset-0 transition-opacity duration-1000 ${active ? "opacity-100" : "opacity-0 pointer-events-none"}`;
  if (banner.link) {
    const external = /^https?:\/\//i.test(banner.link);
    return external ? (
      <a href={banner.link} target="_blank" rel="noopener noreferrer" className={cls} aria-hidden={!active}>{media}</a>
    ) : (
      <Link href={banner.link} className={cls} aria-hidden={!active}>{media}</Link>
    );
  }
  return <div className={cls} aria-hidden={!active}>{media}</div>;
}

/** Light, simple homepage banner. Slides (image / video) are managed in Admin → Settings → Website Banners; with none, a bright default is shown. */
export default function Hero() {
  const { homepage_banners } = usePublicSettings();
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (homepage_banners.length < 2) return;
    const t = setInterval(() => setIndex((i) => (i + 1) % homepage_banners.length), ROTATE_MS);
    return () => clearInterval(t);
  }, [homepage_banners.length]);

  // Fixed navbar sits above, so leave room for it.
  if (homepage_banners.length > 0) {
    return (
      <section className="relative w-full pt-20 md:pt-24 bg-white">
        <div className="relative w-full aspect-[16/9] md:aspect-[1920/700] overflow-hidden bg-[#FBF7F0]">
          {homepage_banners.map((b, i) => (
            <Slide key={`${b.url}-${i}`} banner={b} active={i === index % homepage_banners.length} />
          ))}
          {homepage_banners.length > 1 && (
            <div className="absolute bottom-3 left-0 right-0 flex justify-center gap-2 z-10">
              {homepage_banners.map((_, i) => (
                <button
                  key={i}
                  aria-label={`Show banner ${i + 1}`}
                  onClick={() => setIndex(i)}
                  className={`h-2 rounded-full transition-all ${i === index % homepage_banners.length ? "w-6 bg-[#B8975A]" : "w-2 bg-white/80"}`}
                />
              ))}
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="relative w-full pt-20 md:pt-24 bg-white">
      <div
        className="relative overflow-hidden"
        style={{ background: "linear-gradient(110deg, #FFF8EC 0%, #FDEFD6 55%, #F7E3C0 100%)" }}
      >
        <div className="max-w-[1440px] mx-auto grid md:grid-cols-2 items-center gap-6 px-6 lg:px-12 py-10 md:py-0 md:min-h-[420px]">
          <div className="text-center md:text-left">
            <span className="uppercase tracking-[0.35em] text-[10px] md:text-xs font-semibold block mb-4" style={{ color: "#B8975A" }}>
              Mohali • Chandigarh
            </span>
            <h2 className="font-serif text-3xl md:text-5xl leading-tight" style={{ color: THEME.colors.primary }}>
              Fine Gold &amp; Diamond Jewellery
            </h2>
            <Link
              href="/products"
              className="inline-block mt-8 px-8 py-3.5 uppercase tracking-[0.2em] text-xs rounded-full text-white transition-opacity hover:opacity-90"
              style={{ backgroundColor: THEME.colors.primary }}
            >
              Shop Collections
            </Link>
          </div>
          <div className="relative h-56 md:h-[420px]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={optimizedSrc("/rkm_bg1.png", 1080)}
              fetchPriority="high"
              decoding="async"
              alt="RKM Jewellers collection"
              className="absolute inset-0 w-full h-full object-cover md:rounded-none rounded-2xl"
              style={{ maskImage: "linear-gradient(to right, transparent 0%, black 25%)" }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

"use client";

import { useEffect, useState } from "react";
import { API_BASE_URL, SOCIAL_LINKS } from "../app/constants";

export interface HomepageBanner {
  type: "image" | "video";
  url: string;
  link?: string;
  alt?: string;
}

export interface PublicSettings {
  social_links: { instagram: string; facebook: string; linkedin: string; youtube: string };
  homepage_banners: HomepageBanner[];
}

// Fallbacks used until /settings/public answers (or if it fails). Admin → Settings → Website Banners & Social Links overrides these.
const DEFAULTS: PublicSettings = {
  social_links: { instagram: SOCIAL_LINKS.instagram, facebook: "", linkedin: "", youtube: "" },
  homepage_banners: [],
};

let cache: PublicSettings | null = null;

export function usePublicSettings(): PublicSettings {
  const [settings, setSettings] = useState<PublicSettings>(cache ?? DEFAULTS);
  useEffect(() => {
    if (cache) return;
    fetch(`${API_BASE_URL}/settings/public`)
      .then((r) => r.json())
      .then((d) => {
        cache = {
          social_links: { ...DEFAULTS.social_links, ...(d?.social_links ?? {}) },
          homepage_banners: Array.isArray(d?.homepage_banners) ? d.homepage_banners : [],
        };
        setSettings(cache);
      })
      .catch(() => {});
  }, []);
  return settings;
}

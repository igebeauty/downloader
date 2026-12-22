import React from 'react';
import type { PlatformId } from '../types/downloader';

interface PlatformLogoProps {
  platform: PlatformId;
  size?: number;
  className?: string;
}

const LABELS: Record<PlatformId, string> = {
  youtube: 'YouTube',
  rumble: 'Rumble',
  bitchute: 'BitChute',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  instagram: 'Instagram',
  x: 'X (Twitter)',
  reddit: 'Reddit',
  soundcloud: 'SoundCloud',
  vimeo: 'Vimeo',
  twitch: 'Twitch',
  bandcamp: 'Bandcamp',
  bilibili: 'Bilibili',
  peertube: 'PeerTube',
  spotify: 'Spotify',
  generic: 'Web Stream',
};

export const PlatformLogo: React.FC<PlatformLogoProps> = ({ platform, size = 20, className = '' }) => {
  const safeId: PlatformId = LABELS[platform] ? platform : 'generic';
  return (
    <img
      src={`${import.meta.env.BASE_URL}logos/${safeId}.svg`}
      alt={`${LABELS[safeId]} logo`}
      width={size}
      height={size}
      style={{ width: size, height: size }}
      className={`shrink-0 rounded-md object-contain ${className}`}
      referrerPolicy="no-referrer"
    />
  );
};

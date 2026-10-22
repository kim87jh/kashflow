'use client';
import { useState } from 'react';
import { ImageOff } from 'lucide-react';
// Every thumbnail renders in the same square box; images are cropped to fit, never stretched.
export function Thumbnail({
  src,
  alt,
  size = 'row',
}: {
  src: string | null;
  alt: string;
  size?: 'row' | 'large';
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const broken = !src || failed === src;
  return (
    <span className={`wish-thumb ${size}`} data-testid="wish-thumb">
      {broken ? (
        <ImageOff aria-hidden="true" size={size === 'large' ? 26 : 18} />
      ) : (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(src)}
        />
      )}
    </span>
  );
}

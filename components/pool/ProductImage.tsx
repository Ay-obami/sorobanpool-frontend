'use client';
import Image from 'next/image';
import { useState } from 'react';
import { useSaveData } from '@/lib/network';

export const FALLBACK_PLACEHOLDER = '/images/product-placeholder.svg';
export const DEFAULT_SIZES = '(min-width: 1152px) 1072px, (min-width: 768px) calc(100vw - 80px), calc(100vw - 32px)';
export const SAVE_DATA_SIZES = '(min-width: 768px) 480px, 320px';
export const SAVE_DATA_IMAGE_QUALITY = 45;

interface ProductImageProps {
  src?: string | null;
  alt: string;
  priority?: boolean;
  sizes?: string;
  className?: string;
}

export function ProductImage({
  src,
  alt,
  priority = false,
  sizes = DEFAULT_SIZES,
  className = '',
}: ProductImageProps) {
  const saveData = useSaveData();
  const initialSrc = typeof src === 'string' && src.trim().length > 0 ? src : FALLBACK_PLACEHOLDER;
  const [currentSrc, setCurrentSrc] = useState(initialSrc);
  const [hasError, setHasError] = useState(initialSrc === FALLBACK_PLACEHOLDER);

  const handleError = () => {
    if (!hasError) {
      setHasError(true);
      setCurrentSrc(FALLBACK_PLACEHOLDER);
    }
  };

  const finalAlt = hasError && alt ? `${alt} (placeholder)` : alt || 'Product image';

  return (
    <div
      className={`relative aspect-video w-full overflow-hidden rounded-xl bg-neutral-100 ${className}`}
      data-testid="product-image-container"
      data-save-data={saveData ? 'true' : undefined}
    >
      <Image
        src={currentSrc}
        alt={finalAlt}
        fill
        sizes={saveData ? SAVE_DATA_SIZES : sizes}
        quality={saveData ? SAVE_DATA_IMAGE_QUALITY : undefined}
        priority={priority}
        loading={priority ? undefined : 'lazy'}
        onError={handleError}
        className={saveData ? 'object-cover' : 'object-cover transition-opacity duration-300'}
      />
    </div>
  );
}

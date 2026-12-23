'use client';
import Image from 'next/image';
import { useState } from 'react';
import { useSaveData } from '@/lib/network';

export const FALLBACK_PLACEHOLDER = '/images/product-placeholder.svg';
export const DEFAULT_SIZES = '(min-width: 1152px) 1072px, (min-width: 768px) calc(100vw - 80px), calc(100vw - 32px)';
export const SAVE_DATA_SIZES = '(min-width: 768px) 480px, 320px';
export const SAVE_DATA_IMAGE_QUALITY = 45;

export type ProductImageAspectRatio = 'video' | 'square' | '4/3' | '3/2';

export const ASPECT_RATIO_CLASSES: Record<ProductImageAspectRatio, string> = {
  video: 'aspect-video',
  square: 'aspect-square',
  '4/3': 'aspect-[4/3]',
  '3/2': 'aspect-[3/2]',
};

const TINY_BLUR_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#e5ece7"/><stop offset="100%" stop-color="#cfdcd3"/></linearGradient></defs><rect width="16" height="9" fill="url(#g)"/></svg>';

export const DEFAULT_BLUR_DATA_URL = `data:image/svg+xml;utf8,${encodeURIComponent(TINY_BLUR_SVG)}`;

interface ProductImageProps {
  src?: string | null;
  alt: string;
  priority?: boolean;
  sizes?: string;
  aspectRatio?: ProductImageAspectRatio;
  blurDataURL?: string;
  className?: string;
}

export function ProductImage({
  src,
  alt,
  priority = false,
  sizes = DEFAULT_SIZES,
  aspectRatio = 'video',
  blurDataURL,
  className = '',
}: ProductImageProps) {
  const saveData = useSaveData();
  const initialSrc = typeof src === 'string' && src.trim().length > 0 ? src : FALLBACK_PLACEHOLDER;
  const [currentSrc, setCurrentSrc] = useState(initialSrc);
  const [hasError, setHasError] = useState(initialSrc === FALLBACK_PLACEHOLDER);
  const [isLoaded, setIsLoaded] = useState(initialSrc === FALLBACK_PLACEHOLDER);

  const handleError = () => {
    if (!hasError) {
      setHasError(true);
      setIsLoaded(true);
      setCurrentSrc(FALLBACK_PLACEHOLDER);
    }
  };

  const resolvedBlur = blurDataURL && blurDataURL.trim().length > 0 ? blurDataURL : DEFAULT_BLUR_DATA_URL;
  const useBlurPlaceholder = !hasError;
  const finalAlt = hasError && alt ? `${alt} (placeholder)` : alt || 'Product image';
  const ratioClass = ASPECT_RATIO_CLASSES[aspectRatio];

  return (
    <div
      className={`relative ${ratioClass} w-full overflow-hidden rounded-xl bg-neutral-100 ${className}`}
      data-testid="product-image-container"
      data-aspect-ratio={aspectRatio}
      data-loaded={isLoaded ? 'true' : 'false'}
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
        placeholder={useBlurPlaceholder ? 'blur' : 'empty'}
        blurDataURL={useBlurPlaceholder ? resolvedBlur : undefined}
        onLoad={() => setIsLoaded(true)}
        onError={handleError}
        className={`object-cover ${saveData ? '' : 'motion-safe:transition-[opacity,filter] motion-safe:duration-300'} ${
          isLoaded ? 'blur-0' : 'blur-[2px]'
        }`}
      />
    </div>
  );
}

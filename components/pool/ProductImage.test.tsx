import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ASPECT_RATIO_CLASSES, DEFAULT_SIZES, FALLBACK_PLACEHOLDER, ProductImage, SAVE_DATA_IMAGE_QUALITY, SAVE_DATA_SIZES, type ProductImageAspectRatio } from './ProductImage';

describe('ProductImage component (#76)', () => {
  const originalConnectionDesc = Object.getOwnPropertyDescriptor(navigator, 'connection');

  afterEach(() => {
    if (originalConnectionDesc) {
      Object.defineProperty(navigator, 'connection', originalConnectionDesc);
    } else {
      delete (navigator as Navigator & { connection?: unknown }).connection;
    }
  });

  it('renders provided valid image src with meaningful alt text', () => {
    render(
      <ProductImage
        src="http://localhost:3000/v1/images/rice.jpg"
        alt="Mama Gold Rice 50kg"
        priority
      />,
    );

    const img = screen.getByRole('img');
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute('alt', 'Mama Gold Rice 50kg');
    // next/image encodes or formats src attribute
    expect(img.getAttribute('src')).toContain('rice.jpg');
  });

  it('swaps immediately to fallback placeholder when src is missing (undefined/null)', () => {
    render(<ProductImage src={null} alt="Mama Gold Rice 50kg" />);

    const img = screen.getByRole('img');
    expect(img.getAttribute('src')).toContain(FALLBACK_PLACEHOLDER);
    expect(img).toHaveAttribute('alt', 'Mama Gold Rice 50kg (placeholder)');
  });

  it('swaps immediately to fallback placeholder when src is empty string', () => {
    render(<ProductImage src="   " alt="Mama Gold Rice 50kg" />);

    const img = screen.getByRole('img');
    expect(img.getAttribute('src')).toContain(FALLBACK_PLACEHOLDER);
    expect(img).toHaveAttribute('alt', 'Mama Gold Rice 50kg (placeholder)');
  });

  it('swaps to fallback placeholder when an image load error occurs (onError)', () => {
    render(
      <ProductImage
        src="http://localhost:3000/v1/images/broken.jpg"
        alt="Broken Image"
      />,
    );

    const img = screen.getByRole('img');
    fireEvent.error(img);

    expect(img.getAttribute('src')).toContain(FALLBACK_PLACEHOLDER);
    expect(img).toHaveAttribute('alt', 'Broken Image (placeholder)');
  });

  it('enforces fixed aspect-ratio container to prevent Cumulative Layout Shift (CLS)', () => {
    render(
      <ProductImage
        src="http://localhost:3000/v1/images/rice.jpg"
        alt="Mama Gold Rice 50kg"
      />,
    );

    const container = screen.getByTestId('product-image-container');
    expect(container).toHaveClass('aspect-video');
    expect(container).toHaveClass('relative');
    expect(container).toHaveClass('w-full');
  });

  it('applies the correct responsive sizes attribute for real layout breakpoints', () => {
    render(
      <ProductImage
        src="http://localhost:3000/v1/images/rice.jpg"
        alt="Mama Gold Rice 50kg"
      />,
    );

    const img = screen.getByRole('img');
    expect(img).toHaveAttribute('sizes', DEFAULT_SIZES);
    expect(img).toHaveClass('motion-safe:transition-[opacity,filter]');
  });

  it('sets priority on main above-the-fold image and lazy loading on others', () => {
    const { unmount } = render(
      <ProductImage
        src="http://localhost:3000/v1/images/rice.jpg"
        alt="Main Image"
        priority={true}
      />,
    );

    const mainImg = screen.getByRole('img');
    // In next/image, priority images omit loading="lazy" or use fetchpriority="high"
    expect(mainImg.getAttribute('loading')).not.toBe('lazy');
    unmount();

    render(
      <ProductImage
        src="http://localhost:3000/v1/images/rice-side.jpg"
        alt="Side Image"
        priority={false}
      />,
    );

    const sideImg = screen.getByRole('img');
    expect(sideImg).toHaveAttribute('loading', 'lazy');
  });

  it('uses smaller sizes, lower quality, and disables transition animations when Save-Data is active (#279)', () => {
    Object.defineProperty(navigator, 'connection', {
      value: { saveData: true, effectiveType: '3g' },
      writable: true,
      configurable: true,
    });

    render(
      <ProductImage
        src="http://localhost:3000/v1/images/rice.jpg"
        alt="Mama Gold Rice 50kg"
      />,
    );

    const container = screen.getByTestId('product-image-container');
    expect(container).toHaveAttribute('data-save-data', 'true');

    const img = screen.getByRole('img');
    expect(img).toHaveAttribute('sizes', SAVE_DATA_SIZES);
    expect(SAVE_DATA_IMAGE_QUALITY).toBeLessThan(75);
    expect(img).not.toHaveClass('motion-safe:transition-[opacity,filter]');
  });
});

describe('ProductImage blur placeholder and CLS protection (#274)', () => {
  it('renders a low-quality blur placeholder before load and clears blur once loaded', async () => {
    render(
      <ProductImage
        src="http://localhost:3000/v1/images/rice.jpg"
        alt="Mama Gold Rice 50kg"
      />,
    );

    const container = screen.getByTestId('product-image-container');
    const img = screen.getByRole('img');
    expect(container).toHaveAttribute('data-loaded', 'false');
    expect(img).toHaveClass('blur-[2px]');

    Object.defineProperty(img, 'naturalWidth', { value: 100, configurable: true });
    fireEvent.load(img);
    await waitFor(() => expect(container).toHaveAttribute('data-loaded', 'true'));
    expect(img).toHaveClass('blur-0');
  });

  it('supports a custom blurDataURL placeholder', () => {
    const customBlur = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    render(
      <ProductImage
        src="http://localhost:3000/v1/images/beans.jpg"
        alt="Oloyin Beans"
        blurDataURL={customBlur}
      />,
    );

    const img = screen.getByRole('img');
    expect(img.getAttribute('style')).toContain(customBlur);
  });

  it.each(Object.entries(ASPECT_RATIO_CLASSES) as [ProductImageAspectRatio, string][])(
    'locks %s aspect ratio class (%s) with zero layout shift across loading and error states',
    (ratio, expectedClass) => {
      render(
        <ProductImage
          src="http://localhost:3000/v1/images/oil.jpg"
          alt="Palm Oil"
          aspectRatio={ratio}
        />,
      );

      const container = screen.getByTestId('product-image-container');
      const img = screen.getByRole('img');
      expect(container).toHaveAttribute('data-aspect-ratio', ratio);
      expect(container).toHaveClass(expectedClass, 'relative', 'w-full', 'overflow-hidden');
      expect(img).toHaveClass('object-cover');

      fireEvent.load(img);
      expect(container).toHaveClass(expectedClass, 'relative', 'w-full', 'overflow-hidden');

      fireEvent.error(img);
      expect(container).toHaveClass(expectedClass, 'relative', 'w-full', 'overflow-hidden');
    },
  );
});

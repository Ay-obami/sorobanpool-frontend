/// <reference lib="webworker" />

// Decodes, resizes and re-encodes an image off the main thread.
// Orientation is handled by createImageBitmap ('from-image'); if that fails the
// caller falls back to the main-thread path in lib/upload.ts.

interface CompressRequest {
  file: Blob;
  maxDimension: number;
  quality: number;
  outputType: string;
}

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = async (event: MessageEvent<CompressRequest>) => {
  const { file, maxDimension, quality, outputType } = event.data;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    try {
      const scale = Math.min(1, maxDimension / Math.max(bmp.width, bmp.height));
      const width = Math.round(bmp.width * scale);
      const height = Math.round(bmp.height * scale);
      const canvas = new OffscreenCanvas(width, height);
      const g = canvas.getContext('2d');
      if (!g) throw new Error('Canvas 2D context unavailable');
      if (outputType === 'image/jpeg') {
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, width, height);
      }
      g.drawImage(bmp, 0, 0, width, height);
      const blob = await canvas.convertToBlob({ type: outputType, quality });
      scope.postMessage({ blob });
    } finally {
      bmp.close();
    }
  } catch (err) {
    scope.postMessage({ error: err instanceof Error ? err.message : 'unknown error' });
  }
};

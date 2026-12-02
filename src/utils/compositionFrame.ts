import {AlphaType, ColorType, Skia} from '@shopify/react-native-skia';
import type {GrayImage} from './geometryComposition';

export async function readCompositionFrame(uri: string): Promise<GrayImage | null> {
  try {
    const data = await Skia.Data.fromURI(uri);
    try {
      const image = Skia.Image.MakeImageFromEncoded(data);
      if (!image) return null;
      try {
        const scale = 96 / Math.max(image.width(), image.height());
        const width = Math.max(1, Math.round(image.width() * scale));
        const height = Math.max(1, Math.round(image.height() * scale));
        const surface = Skia.Surface.MakeOffscreen(width, height);
        if (!surface) return null;
        try {
          const canvas = surface.getCanvas();
          canvas.scale(width / image.width(), height / image.height());
          canvas.drawImage(image, 0, 0);
          const rgba = canvas.readPixels(0, 0, {width, height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Opaque});
          if (!rgba || rgba.length !== width * height * 4) return null;
          const pixels = Array.from({length: width * height}, (_, index) => {
            const offset = index * 4;
            return Math.round(.299 * rgba[offset] + .587 * rgba[offset + 1] + .114 * rgba[offset + 2]);
          });
          return {width, height, pixels};
        } finally {
          surface.dispose();
        }
      } finally {
        image.dispose();
      }
    } finally {
      data.dispose();
    }
  } catch {
    return null;
  }
}

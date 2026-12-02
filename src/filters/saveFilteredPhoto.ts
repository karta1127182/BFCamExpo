import {ClipOp, FillType, ImageFormat, Skia} from '@shopify/react-native-skia';
import {File, Paths} from 'expo-file-system';
import {localizedBrightnessMatrix, localizedRosyMatrix, outputDimensions, positionedCropRect, straightenCoverScale, type ExportOptions, type FaceRegion, type PhotoGeometry, type RetouchSettings} from './index';
import {perspectiveMatrix} from '../utils/perspective';
import {makeFaceReshapeLayers} from './faceReshape';
import {addBrushDabs, BRUSH_FEATHER_LAYERS, featherLayerOpacity, healBlendLayers, smoothingBlurRadius} from './manualRetouch';
import {makeSkinSmoothingFilter} from './skinSmoothing';
import {copyPhotoMetadata} from '../utils/editorFiles';
export type ExportRuntimeOptions = {onProgress?: (progress: number) => void; signal?: AbortSignal};
async function checkpoint(runtime: ExportRuntimeOptions, progress: number) {
 runtime.onProgress?.(progress);
 await new Promise<void>(resolve => setTimeout(resolve, 0));
 if (runtime.signal?.aborted) throw new Error('已取消輸出');
}
export async function saveEditedPhoto(sourcePath: string, matrix: number[], geometry: PhotoGeometry, retouch: RetouchSettings, options: ExportOptions = {quality: 95, maxDimension: null}, runtime: ExportRuntimeOptions = {}) {
 await checkpoint(runtime, .05);
 const data = await Skia.Data.fromURI(sourcePath.startsWith('file://') ? sourcePath : `file://${sourcePath}`);
 const image = Skia.Image.MakeImageFromEncoded(data);
 if (!image) {data.dispose(); throw new Error('無法解碼照片');}
 const regionWidth=image.width(), regionHeight=image.height();
 const faces=retouch.faces, brushStrokes=retouch.brushStrokes, healSpots=retouch.healSpots;
 let output: File | null=null;
 try {
  await checkpoint(runtime, .18);
  const surface=Skia.Surface.MakeOffscreen(regionWidth,regionHeight);
  if (!surface) throw new Error('無法建立修圖影像');
  const paint=Skia.Paint(), colorFilter=Skia.ColorFilter.MakeMatrix(matrix);
  let reshapeLayers: ReturnType<typeof makeFaceReshapeLayers>=[];
  try {
   const canvas=surface.getCanvas(); paint.setColorFilter(colorFilter);
   reshapeLayers=makeFaceReshapeLayers(faces,retouch.warpStrokes);
   reshapeLayers.forEach(layer=>canvas.saveLayer(layer.paint));
   canvas.drawImage(image,0,0,paint);
        for (const face of faces) {
          const region = face.region;
          const clipped = {x: Math.max(0, region.x), y: Math.max(0, region.y), width: Math.min(region.width, regionWidth - Math.max(0, region.x)), height: Math.min(region.height, regionHeight - Math.max(0, region.y))};
          if (clipped.width <= 0 || clipped.height <= 0) continue;
          const clipFace = () => {
            if (face.skinMask?.outer.length) {
              const builder = Skia.PathBuilder.Make();
              builder.setFillType(FillType.EvenOdd);
              builder.addPoly(face.skinMask.outer, true);
              face.skinMask.exclusions.forEach(points => builder.addPoly(points, true));
              const pathValue = builder.detach();
              builder.dispose();
              canvas.clipPath(pathValue, ClipOp.Intersect, true);
              pathValue.dispose();
            } else canvas.clipRRect(Skia.RRectXY(Skia.XYWHRect(clipped.x, clipped.y, clipped.width, clipped.height), clipped.width * .45, clipped.height * .45), ClipOp.Intersect, true);
          };
          const smoothing = Math.max(0, Math.min(1, face.smoothing));
          if (smoothing > 0) {
          const blurPaint = Skia.Paint();
          const blurColorFilter = Skia.ColorFilter.MakeMatrix(matrix);
          const smoothingFilter = makeSkinSmoothingFilter(smoothingBlurRadius(image.width(), smoothing), smoothing);
          try {
            blurPaint.setColorFilter(blurColorFilter);
            if (smoothingFilter) blurPaint.setImageFilter(smoothingFilter);
            canvas.save(); clipFace(); canvas.drawImage(image, 0, 0, blurPaint); canvas.restore();
          } finally {
            blurPaint.dispose(); blurColorFilter.dispose(); smoothingFilter?.dispose();
          }
        }
          const whitening = Math.max(0, Math.min(1, face.whitening));
          if (whitening > 0) {
          const whiteningPaint = Skia.Paint();
          const whiteningColorFilter = Skia.ColorFilter.MakeMatrix(localizedBrightnessMatrix(matrix, whitening * .72));
          try {
            whiteningPaint.setColorFilter(whiteningColorFilter);
            whiteningPaint.setAlphaf(Math.min(.65, whitening * .65));
            canvas.save(); clipFace(); canvas.drawImage(image, 0, 0, whiteningPaint); canvas.restore();
          } finally {
            whiteningPaint.dispose(); whiteningColorFilter.dispose();
          }
        }
          const rosy = Math.max(0, Math.min(1, face.rosy));
          if (rosy > 0) {
            const rosyPaint = Skia.Paint(); const rosyFilter = Skia.ColorFilter.MakeMatrix(localizedRosyMatrix(matrix, rosy));
            try { rosyPaint.setColorFilter(rosyFilter); rosyPaint.setAlphaf(Math.min(.62, rosy * .62)); canvas.save(); clipFace(); canvas.drawImage(image, 0, 0, rosyPaint); canvas.restore(); }
            finally { rosyPaint.dispose(); rosyFilter.dispose(); }
          }
          const applyBrightening = (regions: FaceRegion[], amount: number, opacity: number) => {
            if (amount <= 0) return;
            const localPaint = Skia.Paint(); const localFilter = Skia.ColorFilter.MakeMatrix(localizedBrightnessMatrix(matrix, amount));
            try {
              localPaint.setColorFilter(localFilter); localPaint.setAlphaf(opacity);
              for (const localRegion of regions) {
                if (localRegion.width <= 0 || localRegion.height <= 0) continue;
                canvas.save(); canvas.clipRRect(Skia.RRectXY(Skia.XYWHRect(localRegion.x, localRegion.y, localRegion.width, localRegion.height), localRegion.width * .48, localRegion.height * .48), ClipOp.Intersect, true); canvas.drawImage(image, 0, 0, localPaint); canvas.restore();
              }
            } finally { localPaint.dispose(); localFilter.dispose(); }
          };
          const brightEyes = Math.max(0, Math.min(1, face.brightEyes));
          applyBrightening(face.eyes, brightEyes * .7, Math.min(.7, brightEyes * .7));
          const teethWhitening = Math.max(0, Math.min(1, face.teethWhitening));
          applyBrightening(face.mouth ? [face.mouth] : [], teethWhitening * .85, Math.min(.55, teethWhitening * .55));
          const darkCircle = Math.max(0, Math.min(1, face.darkCircle));
          if (darkCircle > 0) {
          const eyePaint = Skia.Paint();
          const eyeColorFilter = Skia.ColorFilter.MakeMatrix(localizedBrightnessMatrix(matrix, darkCircle));
          try {
            eyePaint.setColorFilter(eyeColorFilter);
            for (const eyeRegion of face.underEyes) {
              const eyeClip = {x: Math.max(0, eyeRegion.x), y: Math.max(0, eyeRegion.y), width: Math.min(eyeRegion.width, regionWidth - Math.max(0, eyeRegion.x)), height: Math.min(eyeRegion.height, regionHeight - Math.max(0, eyeRegion.y))};
              if (eyeClip.width <= 0 || eyeClip.height <= 0) continue;
              canvas.save();
              canvas.clipRRect(Skia.RRectXY(Skia.XYWHRect(eyeClip.x, eyeClip.y, eyeClip.width, eyeClip.height), eyeClip.width * .5, eyeClip.height * .5), ClipOp.Intersect, true);
              canvas.drawImage(image, 0, 0, eyePaint);
              canvas.restore();
            }
          } finally {
            eyePaint.dispose(); eyeColorFilter.dispose();
          }
        }
        }
        for (const stroke of brushStrokes) {
          if (!stroke.points.length) continue;
          const strokePaint = Skia.Paint();
          const strokeMatrix = stroke.tool === 'rosy' ? localizedRosyMatrix(matrix, stroke.strength) : localizedBrightnessMatrix(matrix, stroke.tool === 'whitening' ? stroke.strength * .72 : stroke.tool === 'teethWhitening' ? stroke.strength * .85 : stroke.tool === 'brightEyes' ? stroke.strength * .7 : stroke.tool === 'darkCircle' ? stroke.strength : 0);
          const strokeColorFilter = Skia.ColorFilter.MakeMatrix(stroke.tool === 'smoothing' ? matrix : strokeMatrix);
          const strokeSmoothing = stroke.tool === 'smoothing' ? makeSkinSmoothingFilter(smoothingBlurRadius(image.width(), stroke.strength), stroke.strength) : null;
          try {
            strokePaint.setColorFilter(strokeColorFilter); if (strokeSmoothing) strokePaint.setImageFilter(strokeSmoothing);
            for (const [layerIndex, layer] of BRUSH_FEATHER_LAYERS.entries()) {
              const builder = Skia.PathBuilder.Make();
              let strokePath: ReturnType<typeof Skia.Path.Make> | null = null;
              try {
                addBrushDabs(builder, stroke.points, stroke.radius * layer.radius);
                strokePaint.setAlphaf((stroke.tool === 'smoothing' ? 1 : Math.min(.78, stroke.strength * .78)) * featherLayerOpacity(layer.opacity, layerIndex, BRUSH_FEATHER_LAYERS.length, retouch.feather ?? 1));
                strokePath = builder.detach();
                canvas.save(); canvas.clipPath(strokePath, ClipOp.Intersect, true); canvas.drawImage(image, 0, 0, strokePaint); canvas.restore();
              } finally {strokePath?.dispose(); builder.dispose();}
            }
          } finally {strokePaint.dispose(); strokeColorFilter.dispose(); strokeSmoothing?.dispose();}
        }
        for (const spot of healSpots) {
          if (spot.x + spot.radius < 0 || spot.y + spot.radius < 0 || spot.x - spot.radius > regionWidth || spot.y - spot.radius > regionHeight) continue;
          const healPaint = Skia.Paint();
          const healColorFilter = Skia.ColorFilter.MakeMatrix(matrix);
          try {
            healPaint.setColorFilter(healColorFilter);
            for (const layer of healBlendLayers(retouch.feather ?? 1, spot.strength)) {
              const radius = spot.radius * layer.radius;
              healPaint.setAlphaf(layer.opacity);
              canvas.save();
              canvas.clipRRect(Skia.RRectXY(Skia.XYWHRect(spot.x - radius, spot.y - radius, radius * 2, radius * 2), radius, radius), ClipOp.Intersect, true);
              canvas.drawImage(image, spot.x - spot.sourceX, spot.y - spot.sourceY, healPaint);
              canvas.restore();
            }
          } finally { healPaint.dispose(); healColorFilter.dispose(); }
        }
        reshapeLayers.forEach(() => canvas.restore());
        reshapeLayers.forEach(layer => {layer.paint.dispose(); layer.filter.dispose();});
        reshapeLayers = [];

   await checkpoint(runtime, .76);
   surface.flush();
   const edited=surface.makeImageSnapshot();
   try {
    const crop=positionedCropRect(regionWidth,regionHeight,geometry.cropAspect,geometry.rotation,geometry.cropZoom,geometry.cropOffsetX,geometry.cropOffsetY);
    const cw=crop.endX-crop.startX, ch=crop.endY-crop.startY;
    const rotated=geometry.rotation===90||geometry.rotation===270;
    const size=outputDimensions(rotated?ch:cw,rotated?cw:ch,options.maxDimension);
    const target=Skia.Surface.MakeOffscreen(size.width,size.height);
    if (!target) throw new Error('無法建立輸出影像');
    try {
     const c=target.getCanvas();
     c.translate(size.width/2,size.height/2);
     const scale=size.width/(rotated?ch:cw)*straightenCoverScale(cw,ch,geometry.straighten);
     c.scale(scale,scale); c.rotate(geometry.rotation+geometry.straighten,0,0);
     if(geometry.mirrored)c.scale(-1,1);
     c.translate(-cw/2,-ch/2);
     c.concat(perspectiveMatrix(cw,ch,geometry.perspectiveVertical,geometry.perspectiveHorizontal));
     c.translate(-crop.startX,-crop.startY); c.drawImage(edited,0,0);
     target.flush(); await checkpoint(runtime,.9);
     const snapshot=target.makeImageSnapshot();
     try {
      const bytes=snapshot.encodeToBytes(ImageFormat.JPEG,options.quality);
      output=new File(Paths.cache,`bfcam-edited-${Date.now()}.jpg`);
      output.create({overwrite:true}); output.write(bytes);
     } finally {snapshot.dispose();}
    } finally {target.dispose();}
   } finally {edited.dispose();}
  } finally {reshapeLayers.forEach(layer=>{layer.paint.dispose();layer.filter.dispose();});paint.dispose();colorFilter.dispose();surface.dispose();}
  await checkpoint(runtime,.96);
  if(options.preserveMetadata) await copyPhotoMetadata(sourcePath,output!.uri,options.includeLocation===true);
  await checkpoint(runtime,1);
  return output!.uri.replace(/^file:\/\//,'');
 } catch(error) {if(output?.exists)output.delete();throw error;}
 finally {image.dispose();data.dispose();}
}

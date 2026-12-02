import {View} from '../../i18n/components';
import React, {useState} from 'react';
import {LayoutChangeEvent, StyleSheet} from 'react-native';
import {GuideRenderer} from '../GuideRenderer/GuideRenderer';
import {Silhouette} from '../Silhouette/Silhouette';
import {DetectionOverlay} from '../DetectionOverlay/DetectionOverlay';
import {CompositionScoreBadge} from '../CompositionScoreBadge/CompositionScoreBadge';
import {scoreFaceComposition} from '../../utils/compositionScore';
import type {CompositionTemplate} from '../../types/composition';
import type {NormalizedFaceBounds} from '../../utils/compositionRecommender';
import type {SharedValue} from 'react-native-reanimated';
import {PoseDetectionOverlay} from '../PoseDetectionOverlay/PoseDetectionOverlay';
import type {SmartSubjectGeometry} from '../../utils/smartSubjectGeometry';
import {FoodCompositionDrawing} from '../FoodComposition/FoodCompositionDrawing';
import type {FoodComposition} from '../../utils/foodComposition';

type Props = {
  foodComposition?: FoodComposition | null;
  template: CompositionTemplate;
  guidesVisible: boolean;
  silhouetteVisible: boolean;
  silhouetteOpacity: number;
  silhouetteLocked: boolean;
  silhouetteResetKey: number;
  detectedFaces: NormalizedFaceBounds[];
  smartCompositionActive: boolean;
  subjectGeometry: SmartSubjectGeometry | null;
  mirrored: boolean;
  cameraZoom: SharedValue<number>;
  followZoom: boolean;
  showScore?: boolean;
};

export function CompositionOverlay(props: Props) {
  const [size, setSize] = useState({width: 0, height: 0});
  const onLayout = (event: LayoutChangeEvent) => setSize(event.nativeEvent.layout);
  const score = scoreFaceComposition(props.detectedFaces, props.template);

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill} onLayout={onLayout}>
      {props.guidesVisible && <GuideRenderer guides={props.template.guides} />}
      <DetectionOverlay faces={props.detectedFaces} mirrored={props.mirrored} />
      {props.smartCompositionActive && props.silhouetteVisible && props.subjectGeometry && <PoseDetectionOverlay geometry={props.subjectGeometry} mirrored={props.mirrored} opacity={props.silhouetteOpacity} />}
      <CompositionScoreBadge score={props.showScore === false ? null : score} />
      {!props.smartCompositionActive && props.silhouetteVisible && size.width > 0 && size.height > 0 && (
        <Silhouette
          definition={props.foodComposition ? {...props.template.silhouette, width: Math.min(size.width * .9, size.height * .7) / size.width, height: Math.min(size.width * .9, size.height * .7) / size.height} : props.template.silhouette}
          drawing={props.foodComposition ? <FoodCompositionDrawing config={props.foodComposition} /> : undefined}
          containerWidth={size.width}
          containerHeight={size.height}
          opacity={props.silhouetteOpacity}
          locked={props.silhouetteLocked}
          resetKey={props.silhouetteResetKey}
          cameraZoom={props.cameraZoom}
          followZoom={props.followZoom}
        />
      )}
    </View>
  );
}

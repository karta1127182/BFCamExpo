import React from 'react';
import {ActivityIndicator, StyleSheet} from 'react-native';
import {Grid3X3, Mic, MicOff, SwitchCamera, type LucideIcon} from 'lucide-react-native';
import {Pressable, Text, View} from '../../i18n/components';
import {colors} from '../../theme';

type Props = {
  state: 'idle' | 'recording' | 'stopping' | 'saving' | 'saveFailed';
  ready: boolean;
  audio: boolean;
  guides: boolean;
  hint: string;
  error: string;
  notice: string;
  cameraError: boolean;
  bottom: number;
  onLayout: (height: number) => void;
  onToggleAudio: () => void;
  onCapture: () => void;
  onToggleGuides: () => void;
  onRetryCamera: () => void;
  onFlip: () => void;
};

function VideoControl({icon: Icon, label, selected, disabled, onPress}: {
  icon: LucideIcon;
  label: string;
  selected?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return <Pressable accessibilityRole={selected === undefined ? 'button' : 'switch'}
    accessibilityLabel={label} accessibilityState={{checked: selected, disabled}}
    disabled={disabled} onPress={onPress}
    style={[styles.iconButton, selected && styles.iconSelected, disabled && styles.disabled]}>
    <Icon size={20} strokeWidth={1.8} color={selected ? colors.primarySoft : colors.text} />
  </Pressable>;
}

export function VideoControls(props: Props) {
  const {state} = props;
  const recording = state === 'recording';
  const retrySave = state === 'saveFailed';
  const busy = state === 'stopping' || state === 'saving';
  const captureDisabled = busy || (!recording && !retrySave && !props.ready);
  const action = retrySave ? '重試儲存' : recording ? '停止錄影' : '開始錄影';

  return <View style={[styles.dock, {paddingBottom: Math.max(12, props.bottom)}]}
    onLayout={event => props.onLayout(event.nativeEvent.layout.height)}>
    <View style={styles.status}>
      <Text accessibilityLiveRegion="polite" numberOfLines={2} style={styles.statusText}>
        {props.error || props.notice || (recording ? '錄影中' : !props.audio ? '無聲錄影' : '')}
      </Text>
      <Text numberOfLines={1} style={styles.statusText}>{props.hint}</Text>
    </View>
    <View style={styles.row}>
      <View style={styles.side}>
        <VideoControl icon={Grid3X3} label="錄影引導" selected={props.guides} onPress={props.onToggleGuides} />
        <VideoControl icon={props.audio ? Mic : MicOff} label="麥克風" selected={props.audio}
          disabled={busy || recording} onPress={props.onToggleAudio} />
      </View>
      <Pressable style={[retrySave ? styles.retry : styles.shutter, captureDisabled && styles.disabled]}
        accessibilityRole="button" accessibilityLabel={action} disabled={captureDisabled} onPress={props.onCapture}>
        {busy ? <ActivityIndicator color={colors.text} /> : retrySave ? <Text style={styles.retryLabel}>{action}</Text>
          : <View style={[styles.recordDot, recording && styles.stopSquare]} />}
      </Pressable>
      <View style={[styles.side, styles.rightSide]}>
        <VideoControl icon={SwitchCamera} label="翻轉" disabled={busy || recording} onPress={props.onFlip} />
      </View>
    </View>
    {props.cameraError && !recording && !busy &&
      <Pressable accessibilityRole="button" style={styles.retry} onPress={props.onRetryCamera}>
        <Text style={styles.retryLabel}>重新啟動相機</Text>
      </Pressable>}
  </View>;
}

const styles = StyleSheet.create({
  dock: {position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: '#111316', paddingTop: 8, paddingHorizontal: 14, gap: 8, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.borderStrong},
  row: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6},
  side: {flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4},
  rightSide: {justifyContent: 'flex-end'},
  iconButton: {width: 44, height: 44, borderRadius: 22, backgroundColor: '#202327', alignItems: 'center', justifyContent: 'center'},
  iconSelected: {backgroundColor: '#41382A'},
  shutter: {width: 70, height: 70, borderRadius: 35, borderWidth: 2, borderColor: colors.text, alignItems: 'center', justifyContent: 'center'},
  recordDot: {width: 54, height: 54, borderRadius: 27, backgroundColor: '#F45961'},
  stopSquare: {width: 26, height: 26, borderRadius: 6},
  retry: {minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', alignItems: 'center', borderRadius: 14, backgroundColor: '#2D2426'},
  retryLabel: {color: colors.text, fontSize: 13, fontWeight: '700'},
  disabled: {opacity: .42},
  status: {minHeight: 30, justifyContent: 'center'},
  statusText: {color: colors.textSecondary, textAlign: 'center', fontSize: 12},
});

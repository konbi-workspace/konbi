// konbi: the call's devices. The choice belongs to this browser, not to the account.

import type { CallPreferences, CallSource } from './types';

export const PREFERENCES_KEY = 'konbi.calls.devices';
export const DEFAULT_PREFERENCES: CallPreferences = { microphone: '', camera: '', speaker: '', joinMuted: false };

const text = (value: unknown) => (typeof value === 'string' && value.length <= 512 ? value : '');

export function readPreferences(): CallPreferences {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFERENCES_KEY) ?? 'null') as Partial<CallPreferences> | null;
    if (!saved || typeof saved !== 'object') return { ...DEFAULT_PREFERENCES };
    return { microphone: text(saved.microphone), camera: text(saved.camera), speaker: text(saved.speaker), joinMuted: saved.joinMuted === true };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function writePreferences(preferences: CallPreferences): void {
  try {
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
  } catch {
    // For this call only.
  }
}

/** The saved device is wished for, not demanded: one that is gone doesn't fail the call. */
export function microphoneConstraints(deviceId: string): MediaTrackConstraints {
  return {
    deviceId: { ideal: deviceId || 'default' },
    channelCount: { ideal: 1 },
    autoGainControl: true,
    echoCancellation: true,
    noiseSuppression: true,
  };
}

export function cameraConstraints(deviceId: string): MediaTrackConstraints {
  return { ...(deviceId ? { deviceId: { ideal: deviceId } } : {}), width: { ideal: 1280 }, height: { ideal: 720 } };
}

export interface DeviceChoice { id: string; label: string }
export interface DeviceList { microphones: DeviceChoice[]; cameras: DeviceChoice[]; speakers: DeviceChoice[] }
export const NO_DEVICES: DeviceList = { microphones: [], cameras: [], speakers: [] };

/** The devices the browser names. Before permission it names none. */
export function groupDevices(devices: readonly Pick<MediaDeviceInfo, 'deviceId' | 'kind' | 'label'>[]): DeviceList {
  const of = (kind: MediaDeviceKind) => devices
    // "default" and "communications" repeat a real device; the empty choice stands for them.
    .filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications' && d.label)
    .map((d) => ({ id: d.deviceId, label: d.label }));
  return { microphones: of('audioinput'), cameras: of('videoinput'), speakers: of('audiooutput') };
}

export async function listDevices(): Promise<DeviceList> {
  try {
    return groupDevices(await navigator.mediaDevices.enumerateDevices());
  } catch {
    return NO_DEVICES;
  }
}

export const speakerSelectable = () => typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;
export const screenShareSupported = () => typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function';

export type MediaProblem = 'blocked' | 'missing' | null;

/** What went wrong with a device. Null: the person closed the browser's own picker. */
export function mediaProblem(error: unknown, source: CallSource): MediaProblem {
  const name = (error as { name?: string } | null)?.name;
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'missing';
  if (source === 'screen' && (name === 'NotAllowedError' || name === 'AbortError')) return null;
  return 'blocked';
}

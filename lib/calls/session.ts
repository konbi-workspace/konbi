// konbi: one end-to-end encrypted LiveKit call, as Chatto's own app joins it (its
// feature record 016): the same room options, the call's shared key, encryption on
// before connecting. The library loads with the first call.

import type { LocalParticipant, Participant, Room } from 'livekit-client';
import { mediaProblem, microphoneConstraints, speakerSelectable, type MediaProblem } from './devices';
import type {
  CallDeviceKind, CallEndReason, CallPerson, CallPreferences, CallSnapshot, CallSource, CallVideo, CallVideoTrack,
} from './types';

/** LiveKit's track sources, as its permissions name them. */
const PERMITTED = { camera: 1, microphone: 2, screen: 3 } as const;

export interface CallSessionOptions {
  url: string;
  token: string;
  key: string;
  preferences: CallPreferences;
  /** What the person chose to send from the start. */
  microphone: boolean;
  camera: boolean;
  onChange: (snapshot: CallSnapshot) => void;
  onReconnecting: (reconnecting: boolean) => void;
  /** Not called for `leave()`. */
  onEnd: (reason: CallEndReason) => void;
  onProblem: (source: CallSource, problem: Exclude<MediaProblem, null>) => void;
}

export interface CallSession {
  set(source: CallSource, on: boolean): Promise<void>;
  switchDevice(kind: CallDeviceKind, deviceId: string): Promise<void>;
  enableSound(): Promise<void>;
  leave(): Promise<void>;
}

export class CallUnsupportedError extends Error {
  constructor() { super('This browser cannot make end-to-end encrypted calls'); this.name = 'CallUnsupportedError'; }
}

export async function callsSupported(): Promise<boolean> {
  const { isE2EESupported } = await import('livekit-client');
  return isE2EESupported();
}

/** A native companion publisher (a game share) belongs to its owner's tile. */
function ownerOf(participant: Participant): string | null {
  try {
    const owner = (JSON.parse(participant.metadata || '{}') as { ownerIdentity?: unknown }).ownerIdentity;
    return typeof owner === 'string' && owner ? owner : null;
  } catch {
    return null;
  }
}

export function allowedSources(permissions: LocalParticipant['permissions']): Record<CallSource, boolean> {
  if (!permissions) return { microphone: true, camera: true, screen: true };
  const sources = (permissions.canPublishSources ?? []) as unknown as number[];
  const may = (source: number) => permissions.canPublish && (sources.length === 0 || sources.includes(source));
  return { microphone: may(PERMITTED.microphone), camera: may(PERMITTED.camera), screen: may(PERMITTED.screen) };
}

export async function startCall(options: CallSessionOptions): Promise<CallSession> {
  const lk = await import('livekit-client');
  const { AudioPresets, ConnectionQuality, DisconnectReason, ExternalE2EEKeyProvider, RoomEvent, Track, VideoPresets } = lk;
  if (!lk.isE2EESupported()) throw new CallUnsupportedError();

  const { preferences } = options;
  const keyProvider = new ExternalE2EEKeyProvider();
  const worker = new Worker(new URL('livekit-client/e2ee-worker', import.meta.url));
  const room: Room = new lk.Room({
    webAudioMix: false,
    encryption: { keyProvider, worker },
    ...(preferences.speaker && speakerSelectable() ? { audioOutput: { deviceId: preferences.speaker } } : {}),
    audioCaptureDefaults: microphoneConstraints(preferences.microphone) as object,
    videoCaptureDefaults: {
      ...(preferences.camera ? { deviceId: { ideal: preferences.camera } } : {}),
      resolution: VideoPresets.h720.resolution,
    },
    publishDefaults: { audioPreset: AudioPresets.speech, forceStereo: false, dtx: true, red: true, simulcast: true },
    adaptiveStream: { pixelDensity: 'screen' },
    dynacast: true,
    disconnectOnPageLeave: true,
  });

  let over = false;
  let undecryptable = false;
  const end = () => {
    over = true;
    worker.terminate();
  };

  const quality = (p: Participant) => {
    if (p.connectionQuality === ConnectionQuality.Poor) return 'poor' as const;
    if (p.connectionQuality === ConnectionQuality.Lost) return 'lost' as const;
    return p.connectionQuality === ConnectionQuality.Unknown ? 'unknown' as const : 'good' as const;
  };

  const snapshot = (): CallSnapshot => {
    const me = room.localParticipant;
    const people: CallPerson[] = [];
    const videos: CallVideo[] = [];
    for (const p of [me, ...room.remoteParticipants.values()]) {
      const owner = ownerOf(p);
      if (!owner) {
        people.push({
          id: p.identity, name: p.name || p.identity, self: p === me,
          microphone: p.isMicrophoneEnabled, speaking: p.isSpeaking, quality: quality(p),
        });
      }
      for (const publication of p.trackPublications.values()) {
        const source = publication.source === Track.Source.Camera ? 'camera'
          : publication.source === Track.Source.ScreenShare ? 'screen' : null;
        if (!source || !publication.track || publication.isMuted) continue;
        videos.push({ key: `${p.identity}:${source}`, personId: owner ?? p.identity, source, track: publication.track as CallVideoTrack });
      }
    }
    return {
      people,
      videos,
      enabled: { microphone: me.isMicrophoneEnabled, camera: me.isCameraEnabled, screen: me.isScreenShareEnabled },
      allowed: allowedSources(me.permissions),
      soundBlocked: !room.canPlaybackAudio,
      undecryptable,
    };
  };
  const changed = () => { if (!over) options.onChange(snapshot()); };

  const set = async (source: CallSource, on: boolean) => {
    if (over) return;
    const me = room.localParticipant;
    if (on && !allowedSources(me.permissions)[source]) return;
    try {
      if (source === 'microphone') await me.setMicrophoneEnabled(on);
      else if (source === 'camera') await me.setCameraEnabled(on);
      // A tab's own sound may come along; the whole system's would send the call back to itself.
      else await me.setScreenShareEnabled(on, { audio: true, systemAudio: 'exclude' });
    } catch (error) {
      const problem = mediaProblem(error, source);
      if (problem && !over) options.onProblem(source, problem);
    }
    changed();
  };

  for (const event of [
    RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.TrackPublished, RoomEvent.TrackUnpublished,
    RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted,
    RoomEvent.ActiveSpeakersChanged, RoomEvent.ConnectionQualityChanged, RoomEvent.ParticipantNameChanged,
    RoomEvent.AudioPlaybackStatusChanged,
  ] as const) room.on(event, changed);

  room
    .on(RoomEvent.TrackSubscribed, (track) => {
      if (track.kind === Track.Kind.Audio) track.attach();
      changed();
    })
    .on(RoomEvent.TrackUnsubscribed, (track) => {
      if (track.kind === Track.Kind.Audio) track.detach();
      changed();
    })
    .on(RoomEvent.ParticipantPermissionsChanged, (_before, participant) => {
      if (participant === room.localParticipant) {
        // Stop at once what is no longer allowed.
        const allowed = allowedSources(room.localParticipant.permissions);
        const sending = snapshot().enabled;
        for (const source of ['microphone', 'camera', 'screen'] as const) {
          if (sending[source] && !allowed[source]) void set(source, false);
        }
      }
      changed();
    })
    .on(RoomEvent.EncryptionError, () => { undecryptable = true; changed(); })
    .on(RoomEvent.Reconnecting, () => { if (!over) options.onReconnecting(true); })
    .on(RoomEvent.Reconnected, () => { if (!over) { options.onReconnecting(false); changed(); } })
    .on(RoomEvent.Disconnected, (reason) => {
      if (over) return;
      end();
      options.onEnd(
        reason === DisconnectReason.PARTICIPANT_REMOVED ? 'removed'
          : reason === DisconnectReason.DUPLICATE_IDENTITY ? 'elsewhere'
            : reason === DisconnectReason.ROOM_DELETED ? 'closed' : 'disconnected',
      );
    });

  const leave = async () => {
    if (over) return;
    end();
    await room.disconnect().catch(() => {});
  };

  try {
    await keyProvider.setKey(options.key);
    await room.setE2EEEnabled(true);
    await room.connect(options.url, options.token);
  } catch (error) {
    await leave();
    throw error;
  }
  // Listening needs no device: nothing is asked of the browser for what stays off.
  if (options.microphone) await set('microphone', true);
  if (options.camera) await set('camera', true);
  changed();

  return {
    set,
    async switchDevice(kind, deviceId) {
      if (over) return;
      const of = kind === 'microphone' ? 'audioinput' : kind === 'camera' ? 'videoinput' : 'audiooutput';
      if (of === 'audiooutput' && !speakerSelectable()) return;
      await room.switchActiveDevice(of, deviceId || 'default').catch((error: unknown) => {
        if (kind !== 'speaker') options.onProblem(kind, mediaProblem(error, kind) ?? 'blocked');
      });
      changed();
    },
    async enableSound() {
      await room.startAudio().catch(() => {});
      changed();
    },
    leave,
  };
}

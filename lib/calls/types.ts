// konbi: voice and video calls (bulwark-chatto SPEC 10, change K2). What the call's
// screen shows, in plain values: only lib/calls/session.ts knows the call library.

export type CallSource = 'microphone' | 'camera' | 'screen';
export type CallDeviceKind = 'microphone' | 'camera' | 'speaker';
export type CallQuality = 'good' | 'poor' | 'lost' | 'unknown';

/** Why a call ended. */
export type CallEndReason =
  | 'left'          // the person left
  | 'replaced'      // they joined another call
  | 'removed'       // the server took them out (permission or membership)
  | 'elsewhere'     // they joined the same call somewhere else
  | 'closed'        // the call was closed
  | 'disconnected'  // the connection was lost for good
  | 'failed';       // it couldn't be joined

export interface CallPerson {
  id: string;
  name: string;
  self: boolean;
  microphone: boolean;
  speaking: boolean;
  quality: CallQuality;
}

/** What a video element needs. */
export interface CallVideoTrack {
  attach(element: HTMLMediaElement): unknown;
  detach(element: HTMLMediaElement): unknown;
}

export interface CallVideo {
  key: string;
  personId: string;
  source: 'camera' | 'screen';
  track: CallVideoTrack;
}

export interface CallSnapshot {
  people: CallPerson[];
  videos: CallVideo[];
  /** What the person is sending. */
  enabled: Record<CallSource, boolean>;
  /** What the server lets them send. */
  allowed: Record<CallSource, boolean>;
  /** The browser holds back the sound until a click. */
  soundBlocked: boolean;
  /** Something arrived that the call's key doesn't open. */
  undecryptable: boolean;
}

export interface CallPreferences {
  /** Device ids; '' is the system's own choice. */
  microphone: string;
  camera: string;
  speaker: string;
  joinMuted: boolean;
}

"use client";

// The devices of a call: what to use, a picture of the camera and the microphone's
// level. It asks the browser only for what is switched on, and lets go on close.

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { VideoOff } from "@/components/icons";
import { Field } from "@/components/ui/field";
import {
  cameraConstraints, listDevices, mediaProblem, microphoneConstraints, NO_DEVICES, speakerSelectable,
  type DeviceChoice, type MediaProblem,
} from "@/lib/calls/devices";
import type { CallPreferences } from "@/lib/calls/types";

/** A stream of one device while `on`, stopped when it changes or goes. */
function useCapture(kind: "microphone" | "camera", on: boolean, deviceId: string) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [problem, setProblem] = useState<MediaProblem>(null);
  useEffect(() => {
    setProblem(null);
    if (!on) return;
    let done = false;
    let taken: MediaStream | null = null;
    const stop = () => taken?.getTracks().forEach((track) => track.stop());
    const wanted = kind === "microphone" ? { audio: microphoneConstraints(deviceId) } : { video: cameraConstraints(deviceId) };
    Promise.resolve()
      .then(() => navigator.mediaDevices.getUserMedia(wanted))
      .then((got) => {
        taken = got;
        if (done) stop();
        else setStream(got);
      })
      .catch((error: unknown) => { if (!done) setProblem(mediaProblem(error, kind)); });
    return () => {
      done = true;
      stop();
      setStream(null);
    };
  }, [kind, on, deviceId]);
  return { stream, problem };
}

/** How loud the microphone hears, 0 to 1. */
function useLevel(stream: MediaStream | null): number {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    if (!stream || typeof AudioContext === "undefined") return;
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    const timer = setInterval(() => {
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (const s of samples) sum += ((s - 128) / 128) ** 2;
      setLevel(Math.min(1, Math.sqrt(sum / samples.length) * 4));
    }, 100);
    void context.resume().catch(() => {});
    return () => {
      clearInterval(timer);
      setLevel(0);
      void context.close().catch(() => {});
    };
  }, [stream]);
  return level;
}

export function CameraPreview({ stream }: { stream: MediaStream | null }) {
  const t = useTranslations("calls");
  const element = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (element.current) element.current.srcObject = stream;
  }, [stream]);
  return (
    <div className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg border border-border bg-muted">
      {stream ? (
        <video ref={element} autoPlay playsInline muted aria-label={t("camera_preview")} data-testid="call-preview" className="h-full w-full -scale-x-100 object-cover" />
      ) : (
        <span className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
          <VideoOff className="h-6 w-6" aria-hidden="true" />
          {t("camera_off")}
        </span>
      )}
    </div>
  );
}

export function useDeviceSetup({ microphone, camera, preferences }: { microphone: boolean; camera: boolean; preferences: CallPreferences }) {
  const sound = useCapture("microphone", microphone, preferences.microphone);
  const picture = useCapture("camera", camera, preferences.camera);
  const level = useLevel(sound.stream);
  const [devices, setDevices] = useState(NO_DEVICES);
  // The browser names devices once it was allowed to use one.
  useEffect(() => {
    let done = false;
    const read = () => void listDevices().then((list) => { if (!done) setDevices(list); });
    read();
    navigator.mediaDevices?.addEventListener?.("devicechange", read);
    return () => {
      done = true;
      navigator.mediaDevices?.removeEventListener?.("devicechange", read);
    };
  }, [sound.stream, picture.stream]);
  return { sound, picture, level, devices };
}

export function DeviceSelect({ label, devices, value, onChange, error }: {
  label: string;
  devices: DeviceChoice[];
  value: string;
  onChange: (id: string) => void;
  error?: React.ReactNode;
}) {
  const t = useTranslations("calls");
  return (
    <Field label={label} error={error}>
      {/* A saved device that is away stays chosen, and the default stands in. */}
      <select
        value={devices.some((d) => d.id === value) ? value : ""}
        onChange={(e) => onChange(e.target.value)}
        dir="auto"
        className="w-full cursor-pointer rounded-md border border-border bg-muted px-3 py-1.5 text-sm text-foreground transition-colors duration-150 hover:border-muted-foreground focus:outline-hidden focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
      >
        <option value="">{t("default_device")}</option>
        {devices.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
      </select>
    </Field>
  );
}

export function Level({ value }: { value: number }) {
  const t = useTranslations("calls");
  return (
    <div role="meter" aria-label={t("level")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)} data-testid="call-level" className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
      <div className="h-full rounded-full bg-success transition-[width] duration-100" style={{ width: `${Math.round(value * 100)}%` }} />
    </div>
  );
}

export function DeviceFields({ setup, preferences, onChange }: {
  setup: ReturnType<typeof useDeviceSetup>;
  preferences: CallPreferences;
  onChange: (change: Partial<CallPreferences>) => void;
}) {
  const t = useTranslations("calls");
  const { sound, picture, level, devices } = setup;
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <DeviceSelect
          label={t("microphone")}
          devices={devices.microphones}
          value={preferences.microphone}
          onChange={(microphone) => onChange({ microphone })}
          error={sound.problem ? t(`${sound.problem}_microphone`) : undefined}
        />
        {sound.stream && <Level value={level} />}
      </div>
      {speakerSelectable() && devices.speakers.length > 0 && (
        <DeviceSelect label={t("speaker")} devices={devices.speakers} value={preferences.speaker} onChange={(speaker) => onChange({ speaker })} />
      )}
      <DeviceSelect
        label={t("camera")}
        devices={devices.cameras}
        value={preferences.camera}
        onChange={(camera) => onChange({ camera })}
        error={picture.problem ? t(`${picture.problem}_camera`) : undefined}
      />
    </div>
  );
}

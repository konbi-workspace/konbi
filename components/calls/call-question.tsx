"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Mic, MicOff, Phone, Video, VideoOff } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { acceptCall, declineCall, useCallStore } from "@/lib/calls/controller";
import { readPreferences, writePreferences } from "@/lib/calls/devices";
import { callsSupported } from "@/lib/calls/session";
import type { CallPreferences } from "@/lib/calls/types";
import { cn } from "@/lib/utils";
import { CameraPreview, DeviceFields, useDeviceSetup } from "./device-setup";

function Toggle({ on, label, onClick, icons, testId }: { on: boolean; label: string; onClick: () => void; icons: [typeof Mic, typeof MicOff]; testId: string }) {
  const Icon = on ? icons[0] : icons[1];
  return (
    <IconButton
      size="icon-lg"
      label={label}
      aria-pressed={on}
      data-testid={testId}
      onClick={onClick}
      className={cn("rounded-full border", on ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground" : "border-input")}
    >
      <Icon />
    </IconButton>
  );
}

function Question({ title, plugin, current }: { title: string; plugin: string; current: string | null }) {
  const t = useTranslations("calls");
  const [preferences, setPreferences] = useState<CallPreferences>(readPreferences);
  const [microphone, setMicrophone] = useState(() => !readPreferences().joinMuted);
  const [camera, setCamera] = useState(false);
  const [supported, setSupported] = useState<boolean | null>(null);
  const join = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const setup = useDeviceSetup({ microphone, camera, preferences });
  useEffect(() => {
    callsSupported().then(setSupported).catch(() => setSupported(false));
  }, []);
  // The question follows a press inside a plugin's frame, so the focus must come out of
  // it at once, or the keys (Escape too) stay there. Join can take it only when the
  // browser is known to manage calls; until then Cancel holds it.
  useEffect(() => {
    if (supported && cancel.current === cancel.current?.ownerDocument.activeElement) join.current?.focus();
  }, [supported]);
  const change = (next: Partial<CallPreferences>) => {
    const all = { ...preferences, ...next };
    writePreferences(all);
    setPreferences(all);
  };
  return (
    <Dialog
      isOpen
      onClose={declineCall}
      preventOutsideClose
      inPage
      title={t("join_heading", { title })}
      description={t("asked_by", { plugin })}
      initialFocus={cancel}
      testId="call-question"
      footer={
        <>
          <Button ref={cancel} variant="outline" onClick={declineCall}>{t("cancel")}</Button>
          <Button ref={join} disabled={supported !== true} onClick={() => acceptCall({ microphone, camera })} data-testid="call-join">
            <Phone className="me-2 h-4 w-4" aria-hidden="true" />
            {t("join")}
          </Button>
        </>
      }
    >
      <div className="space-y-4 pt-4">
        {supported === false && <p role="alert" className="text-sm text-destructive">{t("unsupported")}</p>}
        {current && <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">{t("leaves_current", { title: current })}</p>}
        <CameraPreview stream={setup.picture.stream} />
        <div className="flex justify-center gap-3">
          <Toggle testId="call-question-microphone" on={microphone} icons={[Mic, MicOff]} label={t(microphone ? "turn_off_microphone" : "turn_on_microphone")} onClick={() => setMicrophone(!microphone)} />
          <Toggle testId="call-question-camera" on={camera} icons={[Video, VideoOff]} label={t(camera ? "turn_off_camera" : "turn_on_camera")} onClick={() => setCamera(!camera)} />
        </div>
        <DeviceFields setup={setup} preferences={preferences} onChange={change} />
      </div>
    </Dialog>
  );
}

export function CallQuestion() {
  const question = useCallStore((s) => s.question);
  const current = useCallStore((s) => s.call?.title ?? null);
  return question ? <Question title={question.title} plugin={question.plugin.name} current={current} /> : null;
}

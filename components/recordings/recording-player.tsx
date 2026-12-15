"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Loader2, Pause, Play } from "lucide-react";

import { Button } from "@/components/ui/button";

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  const minutes = Math.floor(whole / 60);
  return `${minutes}:${String(whole % 60).padStart(2, "0")}`;
}

/**
 * Minimal audio player. Never autoplays: the signed URL is requested only
 * after the user presses Play. Playback and download each ask the server for
 * a fresh short-lived authorization.
 */
export function RecordingPlayer({
  recordingId,
  durationSeconds,
  downloadEnabled,
}: {
  recordingId: string;
  durationSeconds: number | null;
  downloadEnabled: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(durationSeconds ?? 0);
  const [volume, setVolume] = useState(1);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
  }, [volume]);

  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      audio?.pause();
    };
  }, []);

  async function loadPlaybackUrl(): Promise<string | null> {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/recordings/${recordingId}/playback`, {
        cache: "no-store",
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as
          | { error?: string }
          | null;
        throw new Error(body?.error ?? "Playback is not available.");
      }
      const body = (await response.json()) as { url: string };
      setUrl(body.url);
      return body.url;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Playback failed.");
      return null;
    } finally {
      setLoading(false);
    }
  }

  async function togglePlay() {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      return;
    }
    const source = url ?? (await loadPlaybackUrl());
    if (!source) return;
    if (audio.src !== source) audio.src = source;
    try {
      await audio.play();
    } catch {
      setError("Playback failed. Press Play to try again.");
    }
  }

  function seek(value: number) {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = value;
    setCurrent(value);
  }

  async function download() {
    setDownloading(true);
    setError(null);
    try {
      const response = await fetch(`/api/recordings/${recordingId}/download`, {
        cache: "no-store",
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as
          | { error?: string }
          | null;
        throw new Error(body?.error ?? "Download is not available.");
      }
      const body = (await response.json()) as { url: string };
      window.location.assign(body.url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Download failed.");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="mt-3 space-y-2">
      <audio
        ref={audioRef}
        preload="none"
        onTimeUpdate={(event) => setCurrent(event.currentTarget.currentTime)}
        onLoadedMetadata={(event) => {
          const value = event.currentTarget.duration;
          if (Number.isFinite(value) && value > 0) setDuration(value);
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrent(0);
        }}
        onError={() => {
          setPlaying(false);
          setError("The recording could not be played. Request a fresh link.");
        }}
      />

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={togglePlay}
          disabled={loading}
          aria-label={playing ? "Pause recording" : "Play recording"}
        >
          {loading ? (
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
          ) : playing ? (
            <Pause aria-hidden="true" className="size-4" />
          ) : (
            <Play aria-hidden="true" className="size-4" />
          )}
          {playing ? "Pause" : "Play"}
        </Button>

        <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">
          {formatTime(current)}
        </span>
        <input
          type="range"
          min={0}
          max={duration > 0 ? duration : 0}
          step={0.1}
          value={Math.min(current, duration || 0)}
          onChange={(event) => seek(Number(event.target.value))}
          aria-label="Seek"
          className="h-1.5 flex-1 min-w-32 cursor-pointer accent-[var(--color-accent,#0ea5e9)]"
        />
        <span className="w-10 text-xs tabular-nums text-muted-foreground">
          {formatTime(duration)}
        </span>
        <label className="flex items-center gap-1 text-xs text-muted-foreground">
          Volume
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            onChange={(event) => setVolume(Number(event.target.value))}
            aria-label="Volume"
            className="h-1.5 w-16 cursor-pointer"
          />
        </label>
        {downloadEnabled ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={download}
            disabled={downloading}
          >
            {downloading ? (
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            ) : (
              <Download aria-hidden="true" className="size-4" />
            )}
            Download
          </Button>
        ) : null}
      </div>

      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

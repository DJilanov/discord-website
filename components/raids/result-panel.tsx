"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Trophy, Upload, CheckCircle2 } from "lucide-react";
import {
  resultViewSchema,
  resultLabels,
  type ResultView,
} from "@/lib/raids/results-contracts";
import type { EventView } from "@/lib/raids/contracts";
import { postRaid } from "./client-data";
import "./result-panel.css";
import { RaidFollowupPanel } from "./followup-panel";

function localDate(value: string): string {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
function errorText(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "The result could not be saved.";
}
export function RaidResultPanel({
  event,
  open,
  onOpenChange,
}: {
  event: EventView;
  open: boolean;
  onOpenChange: (active: boolean) => void;
}): React.JSX.Element {
  const router = useRouter();
  const [data, setData] = useState<ResultView | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [requestKey, setRequestKey] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [removeScreenshot, setRemoveScreenshot] = useState(false);
  const [outcome, setOutcome] = useState<
    "full_clear" | "partial" | "cancelled"
  >("full_clear");
  const [completedAt, setCompletedAt] = useState(
    localDate(new Date().toISOString()),
  );
  const [finalBoss, setFinalBoss] = useState("");
  const [recap, setRecap] = useState("");
  const [logsUrl, setLogsUrl] = useState("");
  const path = `/api/raids/${event.id}/result`;
  const delivering = Boolean(
    data && ["pending", "delivering", "uncertain"].includes(data.status),
  );
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void fetch(path, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const body: unknown = await response.json();
        if (!response.ok)
          throw new Error(
            body && typeof body === "object" && "error" in body
              ? String(body.error)
              : "Could not load the result.",
          );
        const next = resultViewSchema.parse(body);
        setData(next);
        if (next.draft) {
          setOutcome(next.draft.outcome);
          setCompletedAt(localDate(next.draft.completedAt));
          setFinalBoss(next.draft.finalBoss);
          setRecap(next.draft.recap);
          setLogsUrl(next.draft.logsUrl);
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(errorText(cause));
      });
    return () => controller.abort();
  }, [open, path]);
  useEffect(() => {
    if (!open || !delivering) return;
    const controller = new AbortController();
    const timer = setInterval(() => {
      void fetch(path, { signal: controller.signal, cache: "no-store" })
        .then(async (response) => {
          if (!response.ok)
            throw new Error(
              "Could not check Discord delivery. Your saved result is retained.",
            );
          setData(resultViewSchema.parse(await response.json()));
        })
        .catch((cause: unknown) => {
          if (!controller.signal.aborted) setError(errorText(cause));
        });
    }, 5000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [open, delivering, path]);
  async function save(
    formEvent: React.FormEvent<HTMLFormElement>,
  ): Promise<void> {
    formEvent.preventDefault();
    if (!data) return;
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      form.set(
        "input",
        JSON.stringify({
          outcome,
          completedAt: new Date(completedAt).toISOString(),
          finalBoss,
          recap,
          logsUrl,
          eventVersion: data.eventVersion,
          resultVersion: data.version,
          removeScreenshot,
        }),
      );
      if (file) form.set("screenshot", file);
      const response = await fetch(path, { method: "POST", body: form });
      const body: unknown = await response.json();
      if (!response.ok)
        throw new Error(
          body && typeof body === "object" && "error" in body
            ? String(body.error)
            : "Could not save this preview.",
        );
      setData(resultViewSchema.parse(body));
      setPreview(true);
      setRequestKey(crypto.randomUUID());
      setConfirmed(false);
      setFile(null);
      setRemoveScreenshot(false);
    } catch (cause: unknown) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }
  async function publish(retry = false): Promise<void> {
    if (!data) return;
    setBusy(true);
    setError("");
    try {
      const next = resultViewSchema.parse(
        await postRaid(
          path,
          retry
            ? { operation: "retry" }
            : {
                operation: "publish",
                input: {
                  eventVersion: data.eventVersion,
                  resultVersion: data.version,
                  requestKey,
                  confirm: true,
                },
              },
        ),
      );
      setData(next);
      setPreview(false);
      setConfirmed(false);
      if (!retry && next.published?.outcome === "full_clear") {
        const nextStep = new URL(window.location.href);
        nextStep.hash = "raid-followup";
        window.history.replaceState(window.history.state, "", nextStep);
      }
      router.refresh();
    } catch (cause: unknown) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }
  const draft = data?.draft;
  return (
    <section
      className="raid-result"
      id="raid-result"
      aria-labelledby="raid-result-title"
    >
      <div className="raid-result-heading">
        <div>
          <h2 id="raid-result-title">
            <Trophy size={20} /> Raid result
          </h2>
          <p>
            Document a clear with your final-boss screenshot, then finish the
            run.
          </p>
        </div>
        <button
          className="button secondary"
          type="button"
          onClick={() => onOpenChange(!open)}
        >
          {open
            ? "Close"
            : event.status === "finished"
              ? "View result"
              : "Finish raid"}
        </button>
      </div>
      {open && (
        <div className="raid-result-body">
          {error && (
            <p className="raid-result-error" role="alert">
              {error}
            </p>
          )}
          {!data && !error && <p role="status">Loading result…</p>}
          {!data && error && (
            <button
              className="button secondary"
              onClick={() => {
                onOpenChange(false);
                setError("");
              }}
            >
              Close and retry
            </button>
          )}
          {data && !data.configured && (
            <p role="status">
              The Passed raids forum is not available yet. You can save a
              preview; publishing will be available after setup.
            </p>
          )}
          {event.status === "finished" &&
            data?.published?.outcome === "full_clear" && (
              <RaidFollowupPanel event={event} />
            )}
          {data?.published && (
            <div className="raid-result-status" role="status">
              <strong>
                <CheckCircle2 size={17} />{" "}
                {resultLabels[data.published.outcome]} recorded
              </strong>
              <p>
                {data.status === "sent"
                  ? data.published.outcome !== "full_clear"
                    ? "Result recorded. This raid stays in the list until you confirm a full clear."
                    : data.archiveDone
                      ? "Result synchronized. The original signup is archived and its history is preserved."
                      : "Result synchronized. Original signup archival is pending."
                  : data.status === "blocked"
                    ? "Discord delivery needs attention. Your result and screenshot are saved. Retry delivery after the issue is resolved."
                    : "Synchronizing with Discord. Your result and screenshot are saved."}
              </p>
              {data.discordUrl && (
                <a
                  className="text-link"
                  href={data.discordUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open raid history post →
                </a>
              )}
              {["blocked", "uncertain"].includes(data.status) && (
                <button
                  className="button secondary"
                  type="button"
                  disabled={busy}
                  onClick={() => void publish(true)}
                >
                  Retry delivery safely
                </button>
              )}
            </div>
          )}
          {data &&
            !delivering &&
            (preview && draft ? (
              <div className="raid-result-preview">
                <h3>
                  {resultLabels[draft.outcome]} · {event.raidName}
                </h3>
                <p>
                  {new Date(draft.completedAt).toLocaleString()} ·{" "}
                  {event.capacity} players · Leader:{" "}
                  {event.leaderName || "Organizer"}
                  {event.assistantName
                    ? ` · Assistant: ${event.assistantName}`
                    : ""}
                </p>
                {draft.finalBoss && (
                  <p>
                    <strong>Final boss:</strong> {draft.finalBoss}
                  </p>
                )}
                {draft.hasScreenshot && (
                  <Image
                    unoptimized
                    width={2560}
                    height={1440}
                    className="raid-result-image"
                    src={`${path}/image?draft=1&v=${data.version}`}
                    alt="Final-boss screenshot to publish"
                  />
                )}
                {draft.recap && (
                  <p className="raid-result-recap">{draft.recap}</p>
                )}
                {draft.logsUrl && (
                  <a
                    className="text-link"
                    href={draft.logsUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Combat logs →
                  </a>
                )}
                <p>
                  {draft.outcome === "full_clear"
                    ? "This result will appear in Passed raids and count once in our documented clears."
                    : "This records progress and keeps the raid listed. Only a confirmed full clear moves it to Passed raids."}
                </p>
                <label className="raid-result-consent">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(change) => setConfirmed(change.target.checked)}
                  />
                  {draft.outcome === "full_clear"
                    ? "I confirm the final boss was killed and this screenshot and recap can be published publicly."
                    : "I confirm this progress report. The raid will stay in the list."}
                </label>
                <div className="raid-result-actions">
                  <button
                    className="button secondary"
                    disabled={busy}
                    onClick={() => setPreview(false)}
                  >
                    Back to edit
                  </button>
                  <button
                    className="button primary"
                    disabled={!confirmed || busy || !data.configured}
                    onClick={() => void publish()}
                  >
                    {busy
                      ? "Saving…"
                      : draft.outcome === "full_clear"
                        ? "Publish clear & finish raid"
                        : "Save progress & keep listed"}
                  </button>
                </div>
              </div>
            ) : (
              <form
                className="raid-form"
                onSubmit={(submit) => void save(submit)}
              >
                {data.published && <h3>Correct this result</h3>}
                <div className="raid-result-fields">
                  <label>
                    Result
                    <select
                      value={outcome}
                      onChange={(change) =>
                        setOutcome(change.target.value as typeof outcome)
                      }
                    >
                      <option value="full_clear">Full clear</option>
                      <option value="partial">Partial progress</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </label>
                  <label>
                    Finished at (your local time)
                    <input
                      type="datetime-local"
                      value={completedAt}
                      required
                      onChange={(change) => setCompletedAt(change.target.value)}
                    />
                  </label>
                </div>
                <label>
                  Final boss{outcome === "full_clear" ? " *" : " (optional)"}
                  <input
                    value={finalBoss}
                    maxLength={100}
                    required={outcome === "full_clear"}
                    onChange={(change) => setFinalBoss(change.target.value)}
                  />
                </label>
                <label className="raid-result-upload">
                  <span>
                    <Upload size={17} /> Final-boss screenshot
                    {outcome === "full_clear" ? " *" : " (optional)"}
                  </span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(change) => {
                      setFile(change.target.files?.[0] ?? null);
                      setRemoveScreenshot(false);
                    }}
                    required={
                      outcome === "full_clear" &&
                      (!draft?.hasScreenshot || removeScreenshot)
                    }
                  />
                  <small>
                    PNG, JPEG or WebP, up to 20 MB. Preview before sharing.
                  </small>
                </label>
                {draft?.hasScreenshot && !file && (
                  <>
                    <Image
                      unoptimized
                      width={2560}
                      height={1440}
                      className="raid-result-image"
                      src={`${path}/image?draft=1&v=${data.version}`}
                      alt="Saved final-boss screenshot"
                    />
                    <label className="raid-result-consent">
                      <input
                        type="checkbox"
                        checked={removeScreenshot}
                        onChange={(change) =>
                          setRemoveScreenshot(change.target.checked)
                        }
                      />{" "}
                      Remove saved screenshot
                    </label>
                  </>
                )}
                <label>
                  Short recap (optional)
                  <textarea
                    value={recap}
                    maxLength={1000}
                    rows={3}
                    onChange={(change) => setRecap(change.target.value)}
                  />
                </label>
                <label>
                  Combat logs (optional)
                  <input
                    type="url"
                    value={logsUrl}
                    placeholder="https://…"
                    maxLength={1000}
                    onChange={(change) => setLogsUrl(change.target.value)}
                  />
                </label>
                <button
                  className="button primary"
                  type="submit"
                  disabled={busy}
                >
                  {busy ? "Preparing preview…" : "Preview result"}
                </button>
              </form>
            ))}
        </div>
      )}
    </section>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { CalendarPlus, RefreshCw } from "lucide-react";
import type { EventView } from "@/lib/raids/contracts";
import {
  followupViewSchema,
  type FollowupView,
} from "@/lib/raids/followup-contracts";
import { nextWeeklyRaidStart } from "@/lib/raids/time";
import { postRaid } from "./client-data";
import "./followup-panel.css";

function errorText(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "The next run could not be scheduled.";
}

function recipientLabel(
  recipient: NonNullable<FollowupView["run"]>["recipients"][number],
): string {
  if (recipient.state === "signed_up") return "Signed up";
  if (recipient.state === "declined") return "Declined invitation";
  const labels = {
    pending: "Invitation queued",
    sending: "Sending invitation…",
    sent: "Invited",
    blocked: "Could not DM · check membership or privacy settings",
    failed: "Delivery needs retry",
    uncertain: "Delivery uncertain · check Discord",
    skipped: "Private invitations disabled",
    cancelled: "Invitation no longer needed",
  };
  return labels[recipient.delivery];
}

export function RaidFollowupPanel({
  event,
}: {
  event: EventView;
}): React.JSX.Element {
  const path = `/api/raids/${event.id}/followup`;
  const [data, setData] = useState<FollowupView | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const [title, setTitle] = useState(event.title);
  const [localStart, setLocalStart] = useState(
    nextWeeklyRaidStart(event.startsAt, event.region),
  );
  const [confirmed, setConfirmed] = useState(false);
  const [loadVersion, setLoadVersion] = useState(0);
  const pending = Boolean(
    data?.run &&
    (["pending", "publishing"].includes(data.run.publication) ||
      data.run.recipients.some((recipient) =>
        ["pending", "sending"].includes(recipient.delivery),
      )),
  );
  const ready = Boolean(data);
  useEffect(() => {
    if (ready && window.location.hash === "#raid-followup") {
      document
        .getElementById("raid-followup-heading")
        ?.focus({ preventScroll: true });
      document
        .getElementById("raid-followup")
        ?.scrollIntoView({ block: "start", behavior: "smooth" });
    }
  }, [ready]);

  useEffect(() => {
    const controller = new AbortController();
    void fetch(path, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body: unknown = await response.json();
        if (!response.ok)
          throw new Error(
            body && typeof body === "object" && "error" in body
              ? String(body.error)
              : "Could not load the next run.",
          );
        const next = followupViewSchema.parse(body);
        if (controller.signal.aborted) return;
        setData(next);
        if (next.run && !next.run.eventId) {
          setTitle(next.run.title);
          setLocalStart(next.run.localStart);
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(errorText(cause));
      });
    return () => controller.abort();
  }, [path, loadVersion]);

  useEffect(() => {
    if (!pending) return;
    const controller = new AbortController();
    let checking = false;
    const timer = setInterval(() => {
      if (checking) return;
      checking = true;
      void fetch(path, { cache: "no-store", signal: controller.signal })
        .then(async (response) => {
          if (!response.ok)
            throw new Error(
              "Could not refresh invitations. Your scheduled run is saved.",
            );
          const next = followupViewSchema.parse(await response.json());
          if (!controller.signal.aborted) setData(next);
        })
        .catch((cause: unknown) => {
          if (!controller.signal.aborted) setError(errorText(cause));
        })
        .finally(() => {
          checking = false;
        });
    }, 5000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [pending, path]);

  async function mutate(operation: "create" | "retry"): Promise<void> {
    setBusy(true);
    setError("");
    try {
      const body =
        operation === "retry"
          ? { operation }
          : {
              operation,
              input: {
                sourceVersion: event.version,
                title,
                localStart,
                confirmInvites: true,
              },
            };
      setData(followupViewSchema.parse(await postRaid(path, body)));
      setConfirmed(false);
    } catch (cause: unknown) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  async function submit(form: FormEvent<HTMLFormElement>): Promise<void> {
    form.preventDefault();
    if (!confirmed) return;
    await mutate("create");
  }

  return (
    <section
      id="raid-followup"
      className="raid-followup"
      aria-labelledby="raid-followup-heading"
    >
      <header>
        <div>
          <h3 id="raid-followup-heading" tabIndex={-1}>
            <CalendarPlus size={19} /> Run it again next week?
          </h3>
          <p>
            Keep the group together. Choose the next date and invite the
            previous roster.
          </p>
        </div>
        {!data?.run && (
          <button
            className="button secondary"
            type="button"
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "Not now" : "Schedule next run"}
          </button>
        )}
      </header>
      {error && (
        <p className="raid-result-error" role="alert">
          {error}{" "}
          <button
            type="button"
            className="text-link"
            onClick={() => {
              setError("");
              setLoadVersion((version) => version + 1);
            }}
          >
            Reload status
          </button>
        </p>
      )}
      {!data && !error && <p role="status">Loading previous roster…</p>}
      {data?.run?.eventId ? (
        <>
          <p role="status">
            <strong>Next run scheduled.</strong> Players join by accepting their
            invitation; existing signups are kept.
          </p>
          {data.run.publication !== "sent" && (
            <p role="status">
              {data.run.publication === "blocked"
                ? "The Discord post could not be published. Check the bot’s forum permissions, then retry. Invitations will wait."
                : data.run.publication === "uncertain"
                  ? "We’re checking whether Discord received the post. Invitations will wait; no duplicate post will be created."
                  : "Publishing the Discord signup post. Invitations will follow once it is ready."}
            </p>
          )}
          <Link className="button primary" href={`/raids/${data.run.eventId}`}>
            Open next raid
          </Link>
          <ul className="raid-followup-recipients">
            {data.run.recipients.map((recipient) => (
              <li key={recipient.id}>
                <strong>{recipient.name}</strong>
                <span>{recipientLabel(recipient)}</span>
              </li>
            ))}
          </ul>
          {(data.run.publication === "blocked" ||
            data.run.recipients.some((recipient) =>
              ["blocked", "failed"].includes(recipient.delivery),
            )) && (
            <button
              className="button secondary"
              type="button"
              disabled={busy}
              onClick={() => void mutate("retry")}
            >
              <RefreshCw size={15} /> Retry publication & failed invitations
            </button>
          )}
        </>
      ) : (
        expanded &&
        data && (
          <>
            {!data.available ? (
              <p>
                This option becomes available after a full clear has been
                published for this raid.
              </p>
            ) : (
              <form className="raid-form" onSubmit={submit}>
                <p>
                  The raid keeps its leaders, size and loot rules. Invitations
                  use each player’s previous character and role. Private-message
                  preferences are respected.
                </p>
                <div className="raid-followup-fields">
                  <label>
                    Raid title
                    <input
                      value={title}
                      onChange={(change) =>
                        setTitle(change.currentTarget.value)
                      }
                      minLength={3}
                      maxLength={120}
                      required
                      disabled={busy || Boolean(data.run)}
                    />
                  </label>
                  <label>
                    Date and time (
                    {event.region === "EU"
                      ? "Central European time"
                      : event.region === "NA"
                        ? "Eastern time"
                        : "Sydney time"}
                    )
                    <input
                      type="datetime-local"
                      value={localStart}
                      onChange={(change) =>
                        setLocalStart(change.currentTarget.value)
                      }
                      required
                      disabled={busy || Boolean(data.run)}
                    />
                  </label>
                </div>
                <label className="raid-followup-consent">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(change) =>
                      setConfirmed(change.currentTarget.checked)
                    }
                    disabled={busy}
                  />
                  Post this raid and invite {data.eligiblePlayers} previous
                  raiders.
                </label>
                <button
                  className="button primary"
                  type="submit"
                  disabled={busy || !confirmed}
                >
                  {busy
                    ? "Scheduling…"
                    : data.run
                      ? "Resume scheduling & invitations"
                      : "Post raid & invite roster"}
                </button>
              </form>
            )}
          </>
        )
      )}
    </section>
  );
}

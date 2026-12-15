import { useState } from "react";
import { liveBlocks } from "@/lib/workout/format";
import {
  applyWeights,
  proposeWeights,
  retarget,
  type WeightProposal,
} from "@/lib/workout/weights";
import type { WorkoutSession } from "@/lib/workout/types";

/** Paste the weights a chat chose; see where each goes; apply. */
export function WeightsPanel({
  session,
  onApply,
  onClose,
}: {
  session: WorkoutSession;
  onApply: (next: WorkoutSession) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [proposals, setProposals] = useState<WeightProposal[] | null>(null);
  const blocks = liveBlocks(session);
  const nameOf = (id: string | null) =>
    blocks.find(b => b.id === id)?.name ?? "";
  const ready = proposals?.some(p => p.changes.length > 0) ?? false;

  return (
    <section className="card-surface space-y-3 p-4" data-testid="weights-panel">
      <div>
        <h3 className="text-sm font-semibold text-foreground">
          Add weights from another message
        </h3>
        <p className="text-xs text-muted-foreground">
          Paste the weights as the chat wrote them. Nothing changes until you
          apply.
        </p>
      </div>
      <textarea
        value={text}
        onChange={e => {
          setText(e.target.value);
          setProposals(null);
        }}
        rows={6}
        placeholder={
          "Incline DB Press: 45 lbs warm-up, then 25 lbs\nSeated cable row: 175 lbs"
        }
        aria-label="Weights text"
        className="w-full rounded-lg border border-border bg-background p-2 text-sm"
      />
      {proposals ? (
        <ul className="space-y-2">
          {proposals.length === 0 ? (
            <li className="text-sm text-muted-foreground">
              No weights found in that text.
            </li>
          ) : null}
          {proposals.map((proposal, i) => (
            <li
              key={`${proposal.name}-${i}`}
              className="rounded-lg border border-border p-2 text-sm"
            >
              <div className="text-xs text-muted-foreground">
                "{proposal.name}" goes to
              </div>
              <select
                value={proposal.blockId ?? ""}
                onChange={e =>
                  setProposals(current =>
                    current!.map((p, k) =>
                      k === i ? retarget(session, p, e.target.value || null) : p
                    )
                  )
                }
                aria-label={`Exercise for ${proposal.name}`}
                className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-2"
              >
                <option value="">Don't use</option>
                {blocks.map(b => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              {proposal.changes.length > 0 ? (
                <div className="mt-1 text-xs text-foreground">
                  {nameOf(proposal.blockId)}:{" "}
                  {proposal.changes
                    .map(c => (c.from ? `${c.from} → ${c.to}` : c.to))
                    .join(", ")}
                </div>
              ) : null}
              {proposal.problem ? (
                <div className="mt-1 text-xs text-[#9a7330]">
                  {proposal.problem}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex gap-2">
        {proposals && ready ? (
          <button
            type="button"
            className="h-11 flex-1 rounded-xl bg-primary px-4 font-semibold text-primary-foreground"
            onClick={() => onApply(applyWeights(session, proposals, text))}
          >
            Apply these weights
          </button>
        ) : (
          <button
            type="button"
            disabled={!text.trim()}
            className="h-11 flex-1 rounded-xl bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-50"
            onClick={() => setProposals(proposeWeights(session, text))}
          >
            Match weights
          </button>
        )}
        <button
          type="button"
          className="h-11 rounded-xl border border-border px-4 text-sm"
          onClick={onClose}
        >
          Close
        </button>
      </div>
    </section>
  );
}

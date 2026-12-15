// The earlier study pipeline, plans and course inbox, kept reachable (and
// their saved drafts untouched) until Ashton decides whether to retire them.
// Academics itself no longer depends on any of this.
import { Link, useSearchParams } from "react-router";
import { PageDecisionHeader, SegmentedModeTabs } from "@/components/ui-kit";
import StudyPipelinePanel from "@/components/StudyPipelinePanel";
import { useSupabaseSession } from "@/hooks/useSupabaseSession";

export default function StudyToolsPage() {
  const { isLoading: sessionLoading, userId } = useSupabaseSession();
  const [search, setSearch] = useSearchParams();
  const device = search.get("device") === "1" || (!sessionLoading && !userId && search.get("device") !== "0");

  return (
    <div className="space-y-6">
      <PageDecisionHeader
        title="Study tools"
        question="The earlier study pipeline, plans and course inbox. Course files and study notes are on Academics."
      >
        <SegmentedModeTabs
          value={device ? "device" : "study"}
          onChange={(next) => setSearch({ device: next === "device" ? "1" : "0" }, { replace: true })}
          options={[
            { value: "study", label: "Account" },
            { value: "device", label: "On this device" },
          ]}
        />
      </PageDecisionHeader>
      <Link to="/academics" className="text-sm font-medium text-primary">
        ← Academics
      </Link>
      <StudyPipelinePanel device={device} key={device ? "device" : (userId ?? "guest")} />
    </div>
  );
}

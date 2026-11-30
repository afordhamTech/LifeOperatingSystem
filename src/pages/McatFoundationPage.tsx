// MCAT Study Control Center (spec docs/superpowers/specs/2026-05-21-mcat-control-center-design.md).
import { McatControlCenterView } from "@/components/mcat/McatControlCenterView";
import { useMcatControlCenter } from "@/hooks/useMcatControlCenter";

export default function McatFoundationPage() {
  const mcat = useMcatControlCenter();
  return <McatControlCenterView mcat={mcat} />;
}

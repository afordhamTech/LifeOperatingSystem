// The MCAT packets from the owner's course folder, opened in place. Nothing
// is copied into Life OS: the list is read from the folder each visit, and
// the card says plainly when this browser can't read it.
import { CourseMaterials } from "@/components/school/CourseMaterials";
import { FolderStatus } from "@/components/school/FolderStatus";
import { useSchoolFolder } from "@/hooks/useSchoolFolder";
import { findCourse } from "@/lib/school/catalog";

export function McatPackets() {
  const { snapshot, folder } = useSchoolFolder();
  const course = findCourse(snapshot.catalog, "MCAT");
  if (snapshot.status === "unsupported") {
    // A phone or tablet: say once, quietly, where the packets open.
    return (
      <p className="px-1 text-xs text-muted-foreground" role="note" aria-label="MCAT packets">
        Your MCAT packets open from your course folder in Chrome or Edge on your computer.
      </p>
    );
  }
  return (
    <section className="card-surface space-y-3 p-4" aria-label="MCAT packets">
      <h2 className="text-sm font-semibold text-foreground">Packets</h2>
      {snapshot.status !== "ready" ? (
        <FolderStatus snapshot={snapshot} folder={folder} now={new Date()} compact />
      ) : course ? (
        <CourseMaterials course={course} snapshot={snapshot} folder={folder} />
      ) : (
        <p className="text-sm text-muted-foreground">
          There's no MCAT folder in “{snapshot.folderName}”. A folder whose name starts with “MCAT” shows up here, wherever it is in the folder.
        </p>
      )}
    </section>
  );
}

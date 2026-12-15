export type RemoteMaterial = {
  id: string;
  kind: string;
  title: string;
  unit?: string;
  date?: string;
  content?: string;
  link?: string;
  modified?: string;
};

export type SourceBatch = {
  items: RemoteMaterial[];
  warnings: string[];
  nextCursor?: string;
  checkedAt?: string;
};
export type SchoolCourse = {
  id: string;
  name: string;
  code: string;
  term: string | null;
  active: boolean;
  topicId?: string;
  canvas: SourceBatch;
  hedy: SourceBatch;
};
export type SchoolSnapshot = {
  schema: "life-os-sources/1";
  checkedAt: string;
  warnings: string[];
  courses: SchoolCourse[];
};

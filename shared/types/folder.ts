export interface Folder {
  id: string;
  name: string;
  /** "blocks" = a folder of the blocks library; unset = a workouts folder */
  scope?: "blocks";
  /** The folder this one sits in; unset = top level. Same scope as the parent. */
  parentId?: string;
  createdAt: Date;
  updatedAt: Date;
}

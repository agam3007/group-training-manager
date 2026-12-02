export interface Folder {
  id: string;
  name: string;
  /** "blocks" = a folder of the blocks library; unset = a workouts folder */
  scope?: "blocks";
  createdAt: Date;
  updatedAt: Date;
}

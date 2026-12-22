interface WorkspaceFileDragEvent {
  readonly dataTransfer: {
    readonly types: ReadonlyArray<string>;
    readonly files: Iterable<File>;
    readonly items?: Iterable<{
      readonly kind: string;
      readonly type?: string;
      getAsFile(): File | null;
      webkitGetAsEntry(): { readonly isDirectory: boolean } | null;
    }>;
    dropEffect: string;
  };
  readonly relatedTarget: EventTarget | null;
  readonly currentTarget: {
    contains(target: Node | null): boolean;
  };
  preventDefault(): void;
}

interface WorkspaceFileDropHost {
  setDragActive(active: boolean): void;
  addFiles(files: File[]): void;
  addFolders(folders: File[]): void;
}

function isFileDrag(event: WorkspaceFileDragEvent): boolean {
  return event.dataTransfer.types.includes("Files");
}

function movedWithinDropTarget(event: WorkspaceFileDragEvent): boolean {
  return event.relatedTarget !== null && event.currentTarget.contains(event.relatedTarget as Node);
}

/** Vorssaint's captures carry their file name here, beside the picture data. */
const IMAGE_FILE_NAME_TYPE = "application/x-image-filename";
const IMAGE_FILE_NAME = /[^/\\]+\.(?:avif|gif|heic|jpe?g|png|svg|tiff?|webp)$/i;

/** The name in a Copy Image's `<img src>`; null for inline data and addresses that name no file. */
function imageFileNameFromHtml(html: string): string | null {
  if (!html) return null;
  const images = new DOMParser().parseFromString(html, "text/html").querySelectorAll("img");
  const source = images.length === 1 ? images[0]?.getAttribute("src") : null;
  if (!source || !/^(?:https?|file):/i.test(source)) return null;
  try {
    return decodeURIComponent(new URL(source).pathname.split("/").at(-1) ?? "");
  } catch {
    return null;
  }
}

/** Chromium calls every image copied as picture data `image.png`; this gives it its real name back. */
function nameTransferredImage(files: File[], getData: ((type: string) => string) | undefined) {
  const file = files[0];
  if (!getData || files.length !== 1 || file?.name !== "image.png") return files;
  const name = [getData(IMAGE_FILE_NAME_TYPE), imageFileNameFromHtml(getData("text/html"))].flatMap(
    (candidate) => candidate?.trim().match(IMAGE_FILE_NAME)?.[0] ?? [],
  )[0];
  if (name === undefined) return files;
  // The clipboard holds a PNG whatever the original was.
  const stem = name.slice(0, name.lastIndexOf(".")).slice(0, 200);
  return [new File([file], `${stem}.png`, { type: file.type, lastModified: file.lastModified })];
}

export function splitTransferredFiles(
  dataTransfer: Pick<WorkspaceFileDragEvent["dataTransfer"], "files" | "items"> & {
    getData?(type: string): string;
  },
): {
  files: File[];
  folders: File[];
  /** Image items with no file yet, as Chromium offers a Universal Clipboard photo still on its way. */
  unreadyImages: number;
} {
  if (dataTransfer.items === undefined)
    return { files: Array.from(dataTransfer.files), folders: [], unreadyImages: 0 };

  const files: File[] = [];
  const folders: File[] = [];
  let unreadyImages = 0;
  for (const item of dataTransfer.items) {
    if (item.kind !== "file") continue;
    const file = item.getAsFile();
    if (file === null) {
      if (item.type?.toLowerCase().startsWith("image/")) unreadyImages += 1;
      continue;
    }
    if (item.webkitGetAsEntry()?.isDirectory === true) {
      folders.push(file);
    } else {
      files.push(file);
    }
  }
  return {
    files: nameTransferredImage(files, dataTransfer.getData?.bind(dataTransfer)),
    folders,
    unreadyImages,
  };
}

export function makeWorkspaceFileDropHandlers(host: WorkspaceFileDropHost) {
  return {
    onDragEnter(event: WorkspaceFileDragEvent) {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      if (movedWithinDropTarget(event)) return;
      host.setDragActive(true);
    },
    onDragOver(event: WorkspaceFileDragEvent) {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      host.setDragActive(true);
    },
    onDragLeave(event: WorkspaceFileDragEvent) {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      if (movedWithinDropTarget(event)) return;
      host.setDragActive(false);
    },
    onDrop(event: WorkspaceFileDragEvent) {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      host.setDragActive(false);
      const { files, folders } = splitTransferredFiles(event.dataTransfer);
      if (files.length > 0) host.addFiles(files);
      if (folders.length > 0) host.addFolders(folders);
    },
  };
}

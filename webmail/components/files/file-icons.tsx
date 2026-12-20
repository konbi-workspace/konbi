import {
  File, Folder, Image as ImageIcon, FileText, FileAudio, FileVideo, FileArchive,
  FileSpreadsheet, Presentation, FileCode, Box, PenTool,
  Terminal as TerminalIcon, Database, Type as TypeIcon, Link, Markdown, Brush,
} from "@/components/icons";

// File types by extension and the icon for each, shared by the Files app
// and the composer's Files picker.

const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "gif", "svg", "webp", "bmp", "ico", "avif"]);

export function isImageFile(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase() || "";
  return IMAGE_EXTENSIONS.has(ext);
}

const TEXT_EXTENSIONS = new Set([
  "txt", "md", "markdown", "json", "xml", "html", "htm", "css", "js", "ts",
  "jsx", "tsx", "py", "rb", "java", "c", "cpp", "h", "hpp", "go", "rs",
  "sh", "bash", "zsh", "yaml", "yml", "toml", "ini", "cfg", "conf", "env",
  "log", "csv", "sql", "graphql", "vue", "svelte", "astro", "php", "pl",
  "swift", "kt", "scala", "r", "lua", "vim",
]);

export function isTextFile(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase() || "";
  const baseName = name.toLowerCase();
  return TEXT_EXTENSIONS.has(ext) || ["dockerfile", "makefile", "readme", "license", "changelog"].includes(baseName);
}

// konbi: Markdown and Excalidraw whiteboards have icons of their own, the ones
// Drive's New menu shows for them.
const MARKDOWN_EXTENSIONS = new Set(["md", "markdown", "mdown", "mkd"]);
function isMarkdownFile(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase() || "";
  return MARKDOWN_EXTENSIONS.has(ext);
}

function isWhiteboardFile(name: string): boolean {
  return name.toLowerCase().endsWith(".excalidraw");
}

const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "ogg", "flac", "aac", "m4a", "wma", "opus"]);
export function isAudioFile(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase() || "";
  return AUDIO_EXTENSIONS.has(ext);
}

const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "ogv", "mov", "avi", "mkv", "m4v"]);
export function isVideoFile(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase() || "";
  return VIDEO_EXTENSIONS.has(ext);
}

const PDF_EXTENSIONS = new Set(["pdf"]);
export function isPdfFile(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase() || "";
  return PDF_EXTENSIONS.has(ext);
}

const VECTOR_EXTENSIONS = new Set(["svg", "ai", "eps", "ps", "sketch", "fig", "xd", "gvdesign"]);
function isVectorFile(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase() || "";
  return VECTOR_EXTENSIONS.has(ext);
}

const THREE_D_EXTENSIONS = new Set([
  "obj", "fbx", "gltf", "glb", "stl", "3mf", "step", "stp", "iges", "igs",
  "blend", "3ds", "dae", "usdz", "usd", "usda", "usdc", "ply", "wrl",
  "c4d", "max", "ma", "mb", "dwg", "dxf",
]);
function is3DFile(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase() || "";
  return THREE_D_EXTENSIONS.has(ext);
}

const EXECUTABLE_EXTENSIONS = new Set([
  "exe", "msi", "dmg", "app", "appimage", "deb", "rpm", "snap", "flatpak",
  "bat", "cmd", "com", "scr", "ps1", "apk", "ipa", "jar", "run",
]);
function isExecutableFile(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase() || "";
  return EXECUTABLE_EXTENSIONS.has(ext);
}

const ARCHIVE_EXTENSIONS = new Set([
  "zip", "rar", "7z", "tar", "gz", "bz2", "xz", "zst", "lz", "lzma",
  "tgz", "tbz2", "txz", "cab", "iso", "img",
]);
function isArchiveFile(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase() || "";
  return ARCHIVE_EXTENSIONS.has(ext);
}

const SPREADSHEET_EXTENSIONS = new Set(["xls", "xlsx", "ods", "numbers", "tsv"]);
function isSpreadsheetFile(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase() || "";
  return SPREADSHEET_EXTENSIONS.has(ext);
}

const PRESENTATION_EXTENSIONS = new Set(["ppt", "pptx", "odp", "key"]);
function isPresentationFile(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase() || "";
  return PRESENTATION_EXTENSIONS.has(ext);
}

const WORD_DOCUMENT_EXTENSIONS = new Set(["doc", "docx", "odt", "rtf"]);
function isWordDocumentFile(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase() || "";
  return WORD_DOCUMENT_EXTENSIONS.has(ext);
}

const FONT_EXTENSIONS = new Set(["ttf", "otf", "woff", "woff2", "eot"]);
function isFontFile(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase() || "";
  return FONT_EXTENSIONS.has(ext);
}

const DATABASE_EXTENSIONS = new Set(["db", "sqlite", "sqlite3", "mdb", "accdb"]);
function isDatabaseFile(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase() || "";
  return DATABASE_EXTENSIONS.has(ext);
}

// konbi: one palette for file types, from the theme's colours at the strength
// Drive's menus use, so a type looks the same in the list, the folder tree and
// the New menu, under every theme.
export const FILE_COLORS = {
  folder: "text-warning/80",
  blue: "text-chart-1/80",
  green: "text-chart-2/80",
  amber: "text-chart-3/80",
  red: "text-chart-4/80",
  violet: "text-chart-5/80",
  code: "text-info/80",
  plain: "text-muted-foreground",
} as const;

export type FileIconSize = "sm" | "md" | "lg" | "xl";

const ICON_SIZE_CLASSES: Record<FileIconSize, string> = {
  sm: "w-5 h-5",
  md: "w-6 h-6",
  lg: "w-10 h-10",
  xl: "w-14 h-14",
};

function fileIconFor(name: string): [typeof File, string] {
  const C = FILE_COLORS;
  if (isVectorFile(name)) return [PenTool, C.amber];
  if (is3DFile(name)) return [Box, C.code];
  if (isImageFile(name)) return [ImageIcon, C.green];
  if (isAudioFile(name)) return [FileAudio, C.violet];
  if (isVideoFile(name)) return [FileVideo, C.red];
  if (isArchiveFile(name)) return [FileArchive, C.amber];
  if (isExecutableFile(name)) return [TerminalIcon, C.red];
  if (isSpreadsheetFile(name)) return [FileSpreadsheet, C.green];
  if (isPresentationFile(name)) return [Presentation, C.amber];
  if (isWordDocumentFile(name)) return [FileText, C.blue];
  if (isFontFile(name)) return [TypeIcon, C.violet];
  if (isDatabaseFile(name)) return [Database, C.plain];
  if (isPdfFile(name)) return [FileText, C.red];
  if (isMarkdownFile(name)) return [Markdown, C.amber];
  if (isWhiteboardFile(name)) return [Brush, C.violet];
  if (isTextFile(name)) return [FileCode, C.code];
  return [File, C.plain];
}

/** The icon for a file name; `colored: false` draws every type in the muted text colour. */
export function getFileIconByName(name: string, size: FileIconSize, colored = true) {
  const [Icon, color] = fileIconFor(name);
  return <Icon className={`${ICON_SIZE_CLASSES[size]} shrink-0 ${colored ? color : "text-muted-foreground"}`} />;
}

/**
 * A symlink's icon, whatever its name suggests: it has no content to open
 * (Stalwart 1.0).
 */
export function getSymlinkIcon(size: FileIconSize, label: string) {
  return (
    <Link className={`${ICON_SIZE_CLASSES[size]} shrink-0 text-muted-foreground`} aria-label={label}>
      <title>{label}</title>
    </Link>
  );
}

export function getFolderIcon(size: FileIconSize, colored = true) {
  return <Folder className={`${ICON_SIZE_CLASSES[size]} shrink-0 ${colored ? FILE_COLORS.folder : "text-muted-foreground"}`} />;
}

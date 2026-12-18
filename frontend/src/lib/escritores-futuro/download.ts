export function downloadBlob(
  data: Uint8Array,
  filename: string,
  type: string,
): void {
  const blob = new Blob([data], { type });
  const url = URL.createObjectURL(blob);

  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);

    try {
      anchor.click();
    } finally {
      if (typeof anchor.remove === "function") {
        anchor.remove();
      } else if (typeof document.body.removeChild === "function") {
        document.body.removeChild(anchor);
      }
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}

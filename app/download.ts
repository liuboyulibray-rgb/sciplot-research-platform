export async function saveBlob(blob: Blob, suggestedName: string, description = "File") {
  const picker = (globalThis as typeof globalThis & {
    showSaveFilePicker?: (options: {
      suggestedName: string;
      types: {description: string; accept: Record<string, string[]>}[];
    }) => Promise<{createWritable(): Promise<{write(data: Blob): Promise<void>; close(): Promise<void>}>}>;
  }).showSaveFilePicker;

  if (picker) {
    try {
      const extension = suggestedName.includes(".") ? `.${suggestedName.split(".").pop()}` : "";
      const mime = (blob.type || "application/octet-stream").split(";", 1)[0];
      const options = extension
        ? {suggestedName, types: [{description, accept: {[mime]: [extension]}}]}
        : {suggestedName, types: []};
      const handle = await picker(options);
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return true;
    } catch (error) {
      if ((error as DOMException)?.name === "AbortError") return false;
    }
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.download = suggestedName;
  anchor.href = url;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return true;
}

export async function saveText(
  text: string,
  suggestedName: string,
  type = "application/json;charset=utf-8",
  description = "File",
) {
  return saveBlob(new Blob([text], {type}), suggestedName, description);
}

export function canvasPng(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("PNG encoding failed")), "image/png", 1);
  });
}

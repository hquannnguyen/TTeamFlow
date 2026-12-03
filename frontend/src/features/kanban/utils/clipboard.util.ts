export function extractClipboardImages(clipboardData: DataTransfer | null): File[] {
  if (!clipboardData) return [];
  const files: File[] = [];

  for (const item of Array.from(clipboardData.items || [])) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) {
        const ext = file.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
        const namedFile =
          file.name && file.name !== 'image.png'
            ? file
            : new File([file], `pasted-image-${Date.now()}.${ext}`, {
                type: file.type,
              });
        files.push(namedFile);
      }
    }
  }

  return files;
}

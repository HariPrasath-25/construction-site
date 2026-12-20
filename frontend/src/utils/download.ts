import { apiClient } from '../api/client';

/** Download an authenticated binary file (PDF, XLSX, CSV) from the API. */
export async function downloadBlob(
  url: string,
  filename: string,
  params?: Record<string, string | number | boolean | undefined>
): Promise<void> {
  const res = await apiClient.get(url, { params, responseType: 'blob' });
  const blobUrl = window.URL.createObjectURL(new Blob([res.data]));
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(blobUrl);
}

type FileBridge = {
  onmessage: ((event: { data: string }) => void) | null;
  postMessage: (text: string) => void;
};
function fileBridge(): FileBridge | undefined {
  return (window as Window & { JinsimwooDocuments?: FileBridge })
    .JinsimwooDocuments;
}
function requireUpdatedApp() {
  if (/JinsimwooAndroid\//.test(navigator.userAgent))
    throw Error(
      '파일 저장과 인쇄를 사용하려면 설정의 앱 설치에서 최신 APK로 업데이트하세요.',
    );
}
export function printDocument() {
  const bridge = fileBridge();
  if (bridge) bridge.postMessage(JSON.stringify({ action: 'print' }));
  else {
    requireUpdatedApp();
    window.print();
  }
}
export async function saveDeviceFile(blob: Blob, name: string) {
  const bridge = fileBridge();
  if (!bridge) {
    requireUpdatedApp();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return;
  }
  const id = crypto.randomUUID();
  async function request(action: string, fields: Record<string, unknown> = {}) {
    return new Promise<void>((resolve, reject) => {
      const prior = bridge!.onmessage;
      const finish = () => {
        clearTimeout(timer);
        if (bridge!.onmessage === receive) bridge!.onmessage = prior;
      };
      const receive = (event: { data: string }) => {
        let result;
        try {
          result = JSON.parse(event.data);
        } catch {
          return;
        }
        if (result.id !== id || result.action !== action) {
          prior?.(event);
          return;
        }
        finish();
        if (result.ok) resolve();
        else reject(Error(result.error || '파일을 저장하지 못했습니다.'));
      };
      const timer = setTimeout(
        () => {
          finish();
          reject(Error('파일 저장 응답을 받지 못했습니다. 다시 시도하세요.'));
        },
        action === 'open' ? 600000 : 60000,
      );
      bridge!.onmessage = receive;
      try {
        bridge!.postMessage(JSON.stringify({ id, action, ...fields }));
      } catch (error) {
        finish();
        reject(error);
      }
    });
  }
  try {
    await request('open', { name, mime: blob.type, size: blob.size });
    // Bounded chunks avoid keeping an entire payroll workbook in JavaScript or Java strings.
    const chunk = 96 * 1024;
    for (let offset = 0; offset < blob.size; offset += chunk) {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = () => reject(Error('파일을 읽지 못했습니다.'));
        reader.readAsDataURL(blob.slice(offset, offset + chunk));
      });
      await request('write', { data });
    }
    await request('finish');
  } catch (error) {
    bridge.postMessage(JSON.stringify({ id, action: 'cancel' }));
    throw error;
  }
}

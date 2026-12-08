/// <reference lib="webworker" />
import {
  extractFiles,
  parseWorkbook,
  exportWorkbook,
  zipFiles,
  sampleWorkbook,
} from '@/domain/office/office-workbook.mjs';

const sources = new Map<string, { name: string; bytes: Uint8Array }>();
const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = async ({ data }) => {
  const { id, type, payload } = data;
  try {
    let value: any;
    if (type === 'clear') {
      sources.clear();
      value = true;
    } else if (type === 'import') {
      const { files, errors } = await extractFiles(payload.files);
      if (
        sources.size + files.length > 100 ||
        [...sources.values(), ...files].reduce(
          (sum, file) => sum + file.bytes.byteLength,
          0,
        ) >
          100 * 1024 * 1024
      )
        throw Error(
          '한 작업은 엑셀 100개·100MB까지입니다. 새 작업으로 나누어 열어 주세요.',
        );
      const documents: any[] = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i],
          sourceId = crypto.randomUUID();
        scope.postMessage({
          id,
          progress: `${i + 1}/${files.length} · ${file.name}`,
        });
        try {
          const docs = await parseWorkbook(file.bytes, file.name, sourceId);
          sources.set(sourceId, file);
          documents.push(...docs);
        } catch (error) {
          errors.push(`${file.name}: ${(error as Error).message}`);
        }
      }
      value = { documents, errors };
    } else if (type === 'remap') {
      const file = sources.get(payload.sourceId);
      if (!file) throw Error('파일을 다시 열어 주세요.');
      value = await parseWorkbook(
        file.bytes,
        file.name,
        payload.sourceId,
        payload.mappings,
      );
    } else if (type === 'export') {
      const files = [];
      const ids = [
        ...new Set<string>(payload.documents.map((d: any) => d.sourceId)),
      ];
      for (const sourceId of ids) {
        const docs = payload.documents.filter(
          (d: any) => d.sourceId === sourceId,
        );
        const original = sources.get(sourceId);
        if (!original && docs.some((doc: any) => !doc.synthetic))
          throw Error(
            '원본 파일 정보가 사라졌습니다. 새 작업에서 파일을 다시 열어 주세요.',
          );
        files.push({
          name: original?.name || `${docs[0].employeeName}.xlsx`,
          bytes: await exportWorkbook(original?.bytes, docs),
        });
      }
      const single = payload.single && files.length === 1;
      const bytes = single ? files[0].bytes : await zipFiles(files);
      value = {
        bytes:
          single && bytes.buffer === sources.get(ids[0])?.bytes.buffer
            ? new Uint8Array(bytes)
            : bytes,
        filename: single
          ? files[0].name.split('/').at(-1)
          : '진심우-근태-수정본.zip',
      };
    } else if (type === 'sample')
      value = { bytes: await sampleWorkbook(), filename: '예제 직원.xlsx' };
    else throw Error('지원하지 않는 작업입니다.');
    if (value?.bytes instanceof Uint8Array)
      scope.postMessage({ id, value }, [value.bytes.buffer]);
    else scope.postMessage({ id, value });
  } catch (error) {
    scope.postMessage({
      id,
      error: (error as Error).message || '파일을 처리하지 못했습니다.',
    });
  }
};

import {
  cropBounds,
  enhancePixels,
  reconcileOcr,
  removeTableLines,
} from '@/domain/platform/ocr-roster.mjs';

export type CropRegion = { x0: number; y0: number; x1: number; y1: number };

export async function readRosterPhoto(
  file: File,
  knownNames: string[],
  options: {
    region?: CropRegion;
    signal: AbortSignal;
    onProgress: (progress: number, label: string) => void;
  },
) {
  const { signal, onProgress } = options;
  const deadline = Date.now() + 150_000;
  let finished = false;
  const ensureActive = () => {
    if (signal.aborted) throw new DOMException('취소', 'AbortError');
  };
  const abortable = <T>(task: Promise<T>): Promise<T> =>
    new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timeout);
        signal.removeEventListener('abort', abort);
      };
      const abort = () => {
        cleanup();
        reject(new DOMException('취소', 'AbortError'));
      };
      const timeout = setTimeout(
        () => {
          cleanup();
          reject(Error('사진 인식 시간이 초과됐습니다.'));
        },
        Math.max(1, deadline - Date.now()),
      );
      if (signal.aborted) abort();
      else signal.addEventListener('abort', abort, { once: true });
      task.then(
        (value) => {
          cleanup();
          resolve(value);
        },
        (error) => {
          cleanup();
          reject(error);
        },
      );
    });
  let worker: import('tesseract.js').Worker | undefined;
  let image: HTMLImageElement | undefined;
  const sourceUrl = URL.createObjectURL(file);
  const canvas = document.createElement('canvas');
  const cancelWorker = () => {
    void worker?.terminate().catch(() => {});
  };
  signal.addEventListener('abort', cancelWorker, { once: true });
  try {
    ensureActive();
    onProgress(2, '사진 확대·보정 중');
    image = new Image();
    image.src = sourceUrl;
    await abortable(image.decode());
    ensureActive();
    const crop = cropBounds(
      options.region,
      image.naturalWidth,
      image.naturalHeight,
    );
    const scale = Math.min(
      2.5,
      Math.max(1, 2400 / Math.max(crop.width, crop.height)),
      3200 / Math.max(crop.width, crop.height),
      Math.sqrt(4_000_000 / (crop.width * crop.height)),
    );
    canvas.width = Math.max(1, Math.round(crop.width * scale)) + 32;
    canvas.height = Math.max(1, Math.round(crop.height * scale)) + 32;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw Error('사진 처리에 실패했습니다.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      image,
      crop.left,
      crop.top,
      crop.width,
      crop.height,
      16,
      16,
      canvas.width - 32,
      canvas.height - 32,
    );
    // Correct dark screenshots on both passes without destroying colored text.
    const corrected = ctx.getImageData(
      16,
      16,
      canvas.width - 32,
      canvas.height - 32,
    );
    const sampleDark = (() => {
      let dark = 0,
        samples = 0;
      for (let i = 0; i < corrected.data.length; i += 128) {
        samples++;
        if (
          corrected.data[i] + corrected.data[i + 1] + corrected.data[i + 2] <
          300
        )
          dark++;
      }
      return dark > samples * 0.6;
    })();
    if (sampleDark) {
      enhancePixels(corrected.data);
      ctx.putImageData(corrected, 16, 16);
    }
    onProgress(8, '한글 인식 준비 중 · 첫 실행은 조금 걸립니다');
    const { createWorker, PSM } = await import('tesseract.js');
    ensureActive();
    let stage = 0;
    // Tesseract accepts additional init parameters beyond its TypeScript shortlist.
    const modelConfig = {
      load_system_dawg: '0',
      load_freq_dawg: '0',
      load_number_dawg: '0',
      tessedit_load_sublangs: '',
    };
    worker = await abortable(
      createWorker(
        ['kor', 'eng'],
        1,
        {
          workerPath: '/ocr/worker.min.js',
          corePath: '/ocr',
          langPath: '/ocr/accurate-v1',
          cachePath: 'jinsimwoo-ocr-accurate-v1',
          errorHandler: () => {},
          logger: (message) => {
            if (signal.aborted) return;
            if (message.status === 'recognizing text')
              onProgress(
                15 + stage * 38 + Math.round(message.progress * 37),
                stage === 0
                  ? '1/2 · 표 안의 이름 읽는 중'
                  : '2/2 · 다른 방식으로 다시 확인 중',
              );
          },
        },
        modelConfig,
      ).then(async (ready) => {
        if (signal.aborted || finished) {
          await ready.terminate();
          throw new DOMException('취소', 'AbortError');
        }
        return ready;
      }),
    );
    ensureActive();
    if (!worker) throw Error('이름 인식을 준비하지 못했습니다.');
    await abortable(
      worker.setParameters({
        preserve_interword_spaces: '1',
        user_defined_dpi: '300',
        tessedit_pageseg_mode: PSM.SPARSE_TEXT,
      }),
    );
    const first = await abortable(
      worker.recognize(
        canvas,
        { rotateAuto: true },
        { text: true, blocks: true },
      ),
    );
    ensureActive();
    stage = 1;
    const pixels = ctx.getImageData(
      16,
      16,
      canvas.width - 32,
      canvas.height - 32,
    );
    enhancePixels(pixels.data);
    removeTableLines(pixels.data, pixels.width, pixels.height);
    ctx.putImageData(pixels, 16, 16);
    await abortable(
      worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK }),
    );
    const second = await abortable(
      worker.recognize(
        canvas,
        { rotateAuto: true },
        { text: true, blocks: true },
      ),
    );
    ensureActive();
    onProgress(96, '인식 결과와 가입 이름 비교 중');
    const result = reconcileOcr([first.data, second.data], knownNames);
    ensureActive();
    onProgress(100, '인식 완료');
    return result;
  } finally {
    finished = true;
    signal.removeEventListener('abort', cancelWorker);
    if (worker) await worker.terminate().catch(() => {});
    canvas.width = canvas.height = 1;
    if (image) image.src = '';
    URL.revokeObjectURL(sourceUrl);
  }
}

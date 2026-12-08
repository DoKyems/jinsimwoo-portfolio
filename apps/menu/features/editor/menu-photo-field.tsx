"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ImagePlus, LoaderCircle, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function MenuPhotoField({
  name,
  photo,
  uploading,
  disabled,
  error,
  onChoose,
  onRemove,
  onDismissError,
}: {
  name: string;
  photo: string | null;
  uploading: boolean;
  disabled: boolean;
  error?: string;
  onChoose: (file: File) => void;
  onRemove: () => void;
  onDismissError: () => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  useEffect(() => setPreviewFailed(false), [photo]);
  return (
    <div className="photo-editor" aria-busy={uploading}>
      <div className="photo-field-heading">
        <span>메뉴 사진</span>
        <span>선택</span>
      </div>
      <label
        htmlFor={id}
        className={`photo-picker ${photo && !previewFailed ? "has-photo" : ""} ${uploading ? "uploading" : ""} ${disabled ? "disabled" : ""}`}
      >
        {photo && !previewFailed ? (
          <img
            src={`/api/photos/${photo}`}
            alt={`${name || "메뉴"} 사진 미리보기`}
            onError={() => setPreviewFailed(true)}
          />
        ) : (
          <>
            <ImagePlus aria-hidden="true" />
            <span>{previewFailed ? "사진 다시 선택" : "사진을 추가해 주세요"}</span>
            <small>앨범에서 선택</small>
          </>
        )}
        {uploading && (
          <span className="upload-cover" role="status">
            <LoaderCircle className="spin" />
            사진 업로드 중
          </span>
        )}
        <input
          id={id}
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
          aria-label={`${name || "메뉴"} 사진 선택`}
          aria-describedby={error ? `${id}-error` : `${id}-help`}
          aria-invalid={Boolean(error)}
          disabled={disabled}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) onChoose(file);
          }}
        />
      </label>
      <div className="photo-controls">
        <Button
          variant="outline"
          className="photo-select-button"
          disabled={disabled}
          onClick={() => input.current?.click()}
        >
          {photo ? <RefreshCw /> : <ImagePlus />}
          {photo ? "사진 변경" : "사진 추가"}
        </Button>
        {photo && (
          <Button variant="ghost" disabled={disabled} onClick={onRemove}>
            <X />
            사진 제거
          </Button>
        )}
      </div>
      <p className="photo-help" id={`${id}-help`}>
        {photo
          ? "변경 내용을 반영하면 메뉴판에 표시됩니다."
          : "사진 없이도 메뉴명·설명·가격이 표시됩니다."}
      </p>
      {error && (
        <div className="photo-error" id={`${id}-error`} role="alert">
          <p>{error}</p>
          <button disabled={disabled} onClick={onDismissError}>
            {photo ? "기존 사진 유지" : "사진 없이 계속"}
          </button>
        </div>
      )}
    </div>
  );
}

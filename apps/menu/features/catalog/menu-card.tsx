"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import type { MenuItem } from "@/lib/menu-types";

const money = new Intl.NumberFormat("ko-KR");

export default function MenuCard({ item }: { item: MenuItem }) {
  const [failed, setFailed] = useState(false);
  const showPhoto = Boolean(item.photo) && !failed;
  return (
    <article className={`menu-item ${showPhoto ? "with-photo" : "without-photo"}`}>
      <div className="menu-copy">
        <div className="menu-summary">
          <div className="menu-text">
            <h2>{item.name.replace(/\s+(\d{4})$/u, "\u00a0$1")}</h2>
          </div>
          {showPhoto && (
            <img
              className="menu-photo"
              src={`/api/photos/${item.photo}`}
              alt={item.name}
              loading="lazy"
              decoding="async"
              onError={() => setFailed(true)}
            />
          )}
        </div>
        {item.description && <p className="menu-description">{item.description}</p>}
        <div className="menu-details">
          {item.unit && <span className="menu-unit">{item.unit}</span>}
          <p className="menu-price">
            {money.format(item.price)}
            <span>원</span>
          </p>
        </div>
        {failed && (
          <button
            className="photo-retry"
            onClick={() => setFailed(false)}
            aria-label={`${item.name} 사진 다시 불러오기`}
          >
            <RefreshCw aria-hidden="true" />
            사진 다시 보기
          </button>
        )}
      </div>
    </article>
  );
}

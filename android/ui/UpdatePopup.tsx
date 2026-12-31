import { KittenFace } from "./KittenFace";
import { useEffect, useRef } from "react";
import { Download, RefreshCw } from "lucide-react";
import "./update.css";

function Kitten() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="280"
      height="184"
      viewBox="0 0 280 184"
      className="peek"
      aria-hidden="true"
    >
      <g
        fill="#ffb05f"
        stroke="#743313"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <g className="stars" stroke="none">
          <path
            d="M37 68q1 14 12 15-11 1-12 15-2-14-12-15 10-1 12-15"
            fill="#ffda88"
          />
          <path
            d="M220 22q1 13 11 14-10 1-11 14-1-13-11-14 10-1 11-14"
            fill="#ffe49c"
          />
          <path
            d="M16 107q1 8 7 9-6 1-7 9-1-8-7-9 6-1 7-9M62 36q1 8 7 9-6 1-7 9-1-8-7-9 6-1 7-9"
            fill="#fff1d2"
          />
          <path d="M250 64c-15-9-5-18 0-11 5-7 15 2 0 11Z" fill="#ffa5a1" />
        </g>
        <defs>
          <clipPath id="updateEdge">
            <rect x="-20" y="-15" width="320" height="167" />
          </clipPath>
        </defs>
        <g clipPath="url(#updateEdge)">
          <g className="pop">
            <path d="M80 162Q91 112 140 114T200 162" />
            <KittenFace />
            <g className="wave">
              <path
                fill="#ffa654"
                d="M-55 70C-51 53-39 40-28 31Q-15 20-16-2L16-2Q26 38-6 71Z"
              />
              <path
                fill="#df752c"
                stroke="none"
                d="M15 22Q1 23-1 27T13 30ZM-26 32Q-16 32-13 38T-33 38Z"
              />
              <g className="mitten">
                <path
                  fill="#fff3df"
                  d="M-16 3C-18-6-24-9-23-20Q-22-31-12-32C-7-43 8-43 13-32Q24-30 23-18C22-10 18-6 16 3Q13 10 5 8Q0 13-6 8Q-12 10-16 3Z"
                />
                <g transform="translate(0 -16) scale(1.09)">
                  <g fill="#f58888" stroke="none">
                    <ellipse
                      cx="-11.4"
                      cy="-4"
                      rx="4"
                      ry="5.1"
                      transform="rotate(-16 -11 -4)"
                    />
                    <ellipse cx="0" cy="-9" rx="4.3" ry="5.4" />
                    <ellipse
                      cx="11.4"
                      cy="-4"
                      rx="4"
                      ry="5.1"
                      transform="rotate(16 11 -4)"
                    />
                    <path d="M-10 10Q-10 7-6 5C-3-1 3-1 6 5Q10 7 10 10C10 17 3 14 0 14S-10 17-10 10Z" />
                  </g>
                </g>
              </g>
            </g>
          </g>
        </g>
        <g className="pawLeft" fill="#fff4e3">
          <path d="M73 151C74 133 102 129 109 147Q114 167 93 167C79 168 71 163 73 151Z" />
          <path
            d="M85 165q-3-3-2-9M97 166q-3-4-2-9"
            strokeWidth="2.8"
            fill="none"
          />
        </g>
        <g className="pawRight" fill="#fff4e3">
          <path d="M207 151C206 133 178 129 171 147Q166 167 187 167C201 168 209 163 207 151Z" />
          <path
            d="M195 165q3-3 2-9M183 166q3-4 2-9"
            strokeWidth="2.8"
            fill="none"
          />
        </g>
      </g>
    </svg>
  );
}

type Props = {
  version: string;
  message?: string;
  busy: boolean;
  retry: boolean;
  action: () => void;
  later: () => void;
};

export function UpdatePopup({
  version,
  message,
  busy,
  retry,
  action,
  later,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="updateDialog"
      aria-labelledby="updateTitle"
      onCancel={(e) => {
        e.preventDefault();
        later();
      }}
    >
      <div className="updateWrap">
        <Kitten />
        <div className="updateCard">
          <h2 id="updateTitle">Мур! Есть обновление</h2>
          <p aria-live="polite">
            {message || (
              <>
                Копилка {version}
                <br />
                готова к установке
              </>
            )}
          </p>
          <button disabled={busy} onClick={action}>
            {retry ? <RefreshCw size={20} /> : <Download size={20} />}
            {retry ? "Проверить ещё раз" : "Обновить"}
          </button>
          <button onClick={later}>{busy ? "Свернуть" : "Позже"}</button>
        </div>
      </div>
    </dialog>
  );
}

import { useEffect, useState, type CSSProperties } from "react";
import { Heart, RotateCcw } from "lucide-react";
import { Note, Sheet } from "./common";
import { KittenFace } from "./KittenFace";
import { usePhoneRecord } from "./phone";
import {
  type Progress,
  goal,
  gifts,
  isProgress,
  enterVersion,
  encouragement,
  pat,
} from "./affection";
import "./pet.css";

type Scene = (typeof gifts)[number]["scene"];
const heart = "M0 10C-22-3-7-15 0-6C7-15 22-3 0 10Z";
const star = "M0-12L3-4L12 0L3 4L0 12L-3 4L-12 0L-3-4Z";

function Bloom({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <g transform={"translate(" + x + " " + y + ")"}>
      <g className="petBloom" strokeWidth="2.3" stroke="#984b31" fill={color}>
        <path d="M-7-10C-7-22 8-22 8-10C20-14 24 2 12 4C20 16 6 22 0 12C-6 22-20 16-12 4C-24 0-19-14-7-10Z" />
        <circle r="6" fill="#ffe285" />
      </g>
    </g>
  );
}

function Treasure({ scene }: { scene?: Scene }) {
  if (scene === "flowers")
    return (
      <g className="bouquet">
        <path
          d="M139 221Q123 200 93 183Q123 182 139 201Q155 180 189 181L150 221"
          fill="#75ba73"
          stroke="#427747"
        />
        <path d="M102 183L130 228H150L178 183Z" fill="#ffecc6" />
        <Bloom x={108} y={166} color="#ff909a" />
        <Bloom x={172} y={166} color="#ffba52" />
        <Bloom x={140} y={154} color="#ffefda" />
        <Bloom x={140} y={183} color="#ff7796" />
        <path
          d="M140 214Q117 199 119 215Q121 224 140 214Q164 199 161 215Q158 224 140 214Z"
          fill="#f0828d"
          strokeWidth="3"
        />
      </g>
    );
  if (scene === "party")
    return (
      <g className="partyStar">
        <path
          d="M134 148Q140 138 146 148L155 165L176 168Q185 170 179 178L163 194L166 214Q167 224 158 220L140 211L122 220Q113 224 114 214L117 194L101 178Q95 170 104 168L125 165Z"
          fill="#ffce53"
        />
        <path
          d="M130 182v4m20-4v4m-15 6q5 6 10 0"
          fill="none"
          strokeWidth="3"
        />
      </g>
    );
  if (scene === "hug")
    return (
      <g className="bigHeart">
        <path
          d="M140 226C113 207 90 192 94 169C98 147 125 143 140 162C155 143 182 147 186 169C190 192 167 207 140 226Z"
          fill="#ff7990"
          stroke="#922f46"
        />
        <path
          d="M105 172Q107 161 119 160"
          fill="none"
          stroke="#ffe0db"
          strokeWidth="6"
        />
        <path
          d="M169 192L162 199"
          fill="none"
          stroke="#dc4f74"
          strokeWidth="5"
        />
      </g>
    );
  return (
    <g>
      <circle cx="140" cy="188" r="37" fill="#f4a735" />
      <circle cx="140" cy="184" r="34" fill="#ffda66" />
      <circle
        cx="140"
        cy="184"
        r="26"
        fill="#ffbf3e"
        stroke="#d99133"
        strokeWidth="2"
      />
      <path
        d={heart}
        transform="translate(140 185) scale(1.35)"
        fill="#fff3ac"
        stroke="#ca7827"
        strokeWidth="2"
      />
    </g>
  );
}

function Sprinkles({ scene }: { scene: Scene }) {
  const colors =
    scene === "party"
      ? ["#fab536", "#80cabb", "#9d93ed", "#ff8395"]
      : ["#ff8395", "#ffb14f", "#fa6985", "#ffb096"];
  return (
    <g stroke="none">
      {Array.from({ length: 18 }, (_, i) => {
        const angle = (Math.PI * 2 * i) / 18;
        const x = Math.cos(angle) * (i % 2 ? 124 : 145);
        const y = Math.sin(angle) * 113 - 50;
        return (
          <path
            key={i}
            className="petSpark"
            fill={colors[i % 4]}
            d={scene === "party" || i % 3 === 0 ? star : heart}
            style={
              {
                "--fly-x": x + "px",
                "--fly-y": y + "px",
                "--delay": 0.48 + (i % 3) * 0.38 + "s",
                "--spin": (i % 2 ? 36 : -36) + "deg",
              } as CSSProperties
            }
          />
        );
      })}
    </g>
  );
}

function Cat({ scene }: { scene?: Scene }) {
  return (
    <svg
      className={"petCat " + (scene ?? "waiting")}
      viewBox="-20 -25 320 290"
      aria-hidden="true"
    >
      <ellipse cx="140" cy="239" rx="99" ry="12" fill="#e2bb8a" opacity=".32" />
      <g
        stroke="#743313"
        strokeWidth="4"
        fill="#ffad5d"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {scene && <Sprinkles scene={scene} />}
        <g className="petTail">
          <path d="M189 210Q233 226 232 171C230 141 263 140 261 172Q259 246 189 236Z" />
          <path
            d="M235 170C230 145 262 143 258 174Q247 169 235 170Z"
            stroke="none"
            fill="#fff4e3"
          />
          <path d="M234 184l10 3m-17 13 9 5" stroke="#dc712e" strokeWidth="7" />
        </g>
        <g className="petBody">
          <path d="M101 127Q80 157 74 203Q70 242 140 239T206 203Q200 157 179 127Z" />
          <ellipse
            cx="140"
            cy="191"
            rx="46"
            ry="43"
            fill="#fff4df"
            stroke="none"
          />
          <path
            d="M73 221C48 218 51 244 73 244H95C111 243 106 218 88 219ZM207 221C232 218 229 244 207 244H185C169 243 174 218 192 219Z"
            fill="#fff4df"
          />
          <path
            d="M70 242v-6m10 7v-6m120 6v-6m10 5v-6"
            fill="none"
            strokeWidth="3"
          />
          <g className="petHead">
            <KittenFace />
            {scene === "party" && (
              <g className="partyHat">
                <path d="M112 48L139-9L166 48Q137 58 112 48Z" fill="#80d8c6" />
                <path
                  d="M127 23L151 19M120 39L157 35"
                  stroke="#fffbea"
                  strokeWidth="6"
                />
                <circle cx="139" cy="-7" r="10" fill="#ff7c89" />
              </g>
            )}
          </g>
          <Treasure scene={scene} />
          {[false, true].map((right) => (
            <g
              key={String(right)}
              transform={right ? "translate(280 0) scale(-1 1)" : ""}
            >
              <g className="hugArm">
                <path d="M81 168Q69 199 96 205L111 179Q91 180 89 171" />
                <path
                  d="M95 179C109 171 130 185 119 200Q111 213 93 204Q82 191 95 179Z"
                  fill="#fff3df"
                />
                <path d="M118 201l-5-4m9-4-6-3" strokeWidth="2.8" />
              </g>
            </g>
          ))}
        </g>
      </g>
    </svg>
  );
}

export function Pet({
  storageKey,
  close,
}: {
  storageKey: string;
  close: () => void;
}) {
  const [version] = useState(() => window.Pocket.version());
  const { value, save, error } = usePhoneRecord<Progress>(
    storageKey,
    { hearts: 0, version, gift: 0 },
    isProgress,
  );
  const [replay, again] = useState(0);
  const current = value && enterVersion(value, version);
  useEffect(() => {
    if (current && current !== value) save(current);
  }, [value, version]);
  const full = current?.hearts === goal;
  const gift = full && current ? gifts[current.gift % gifts.length] : undefined;
  function tap() {
    if (!current) return;
    if (full) again((n) => n + 1);
    else save(pat(current));
  }
  return (
    <Sheet
      title="Секретный хранитель"
      close={close}
      className="petSheet"
      actions={
        full && (
          <button
            className="replay"
            onClick={tap}
            aria-label="Ещё раз"
            title="Ещё раз"
          >
            <RotateCcw size={18} />
          </button>
        )
      }
    >
      <Note>{error}</Note>
      {current && (
        <div className="pet">
          <button
            className="petStage"
            aria-label={full ? "Повторить сюрприз" : "Погладить кота"}
            onClick={tap}
          >
            <Cat key={full ? "win-" + replay : "waiting"} scene={gift?.scene} />
            {!full && current.hearts > 0 && (
              <Heart
                className="patHeart"
                key={current.hearts}
                size={27}
                fill="currentColor"
                style={{ left: current.hearts % 2 ? "19%" : "74%" }}
              />
            )}
          </button>
          <h2 aria-live="polite">
            {gift?.title ?? encouragement(current.hearts)}
          </h2>
          <p>{gift?.hint ?? "Погладь меня за ушком"}</p>
          <span
            className="heartCount"
            role="img"
            aria-label={"Сердечки: " + current.hearts}
          >
            <Heart size={17} fill="currentColor" />
            {current.hearts}
          </span>
        </div>
      )}
    </Sheet>
  );
}

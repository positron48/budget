export function KittenFace() {
  return (
    <g className="head">
      <g className="leftEar">
        <path d="M77 91C69 74 66 29 81 24Q91 20 119 56L100 82Z" />
        <path d="M82 75Q76 27 91 39L110 61Z" fill="#ff9482" stroke="none" />
      </g>
      <g className="rightEar">
        <path d="M203 91C211 74 214 29 199 24Q189 20 161 56L180 82Z" />
        <path d="M198 75Q204 27 189 39L170 61Z" fill="#ff9482" stroke="none" />
      </g>
      <path
        d="M68 104C70 73 97 46 140 46S210 73 212 104C221 140 182 158 140 158S59 140 68 104Z"
        fill="#ffa654"
        stroke="none"
      />
      <path
        d="M117 50Q126 48 129 48L128 68Q124 84 117 50M134 47H146Q144 77 140 77T134 47M151 48L163 50Q156 84 152 68Z"
        fill="#de6e28"
        stroke="none"
      />
      <path
        d="M69 107Q77 96 101 104Q123 112 140 98Q157 112 179 104Q203 96 211 107Q219 155 140 158Q61 155 69 107"
        fill="#fff3df"
        stroke="none"
      />
      <path
        d="M74 83C84 83 92 87 90 91Q88 95 70 91M206 83C196 83 188 87 190 91Q192 95 210 91"
        fill="#df752c"
        stroke="none"
      />
      <path
        d="M77 75Q93 46 140 46T203 75M77 75Q62 100 69 122Q80 158 140 158T211 122Q218 100 203 75"
        fill="none"
      />
      <g fill="#ff998b" stroke="none">
        <ellipse cx="93" cy="122" rx="11" ry="6.5" />
        <ellipse cx="187" cy="122" rx="11" ry="6.5" />
      </g>
      <path
        d="M79 115L62 112M78 124L64 130M201 115L218 112M202 124L216 130"
        fill="none"
        strokeWidth="3"
      />
      <g className="eyes" fill="#54260f" stroke="none">
        <ellipse cx="111" cy="103" rx="7.5" ry="9.5" />
        <ellipse cx="169" cy="103" rx="7.5" ry="9.5" />
        <g fill="#fff">
          <circle cx="109" cy="100" r="2.7" />
          <circle cx="167" cy="100" r="2.7" />
        </g>
      </g>
      <path
        className="smile"
        d="M100 106q10-16 21 0M159 106q10-16 21 0"
        fill="none"
        strokeWidth="5"
      />
      <path
        d="M131 121Q131 135 140 135T149 121L140 118Z"
        fill="#ff9384"
        strokeWidth="3"
      />
      <path
        d="M126 117Q129 125 140 118Q151 125 154 117M140 118V113"
        strokeWidth="3.1"
        fill="#fff3df"
      />
      <path
        d="M135 111Q140 108 145 111Q147 113 140 117Q133 113 135 111"
        stroke="none"
        fill="#743313"
      />
    </g>
  );
}

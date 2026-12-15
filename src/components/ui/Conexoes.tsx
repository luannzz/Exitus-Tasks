import React from 'react';

/**
 * Conexões — blocos de cantos redondos (raio 30%) que se fundem pela quina,
 * elemento gráfico do Exitus Design System 2.0. Porte direto de `drawConex`
 * do documento: blocos em diagonal ganham uma ponte côncava; vizinhos do
 * mesmo tom, uma faixa reta. No máximo 2 tons, o tom 2 fica atrás do 1.
 */
export type Cell = [number, number];

interface ConexoesProps {
  /** Lado do bloco, em unidades do viewBox */
  size: number;
  cols: number;
  rows: number;
  /** Blocos do tom 1 (frente) e do tom 2 (atrás) */
  tone1: Cell[];
  tone2?: Cell[];
  colors?: { 1: string; 2: string };
  className?: string;
  style?: React.CSSProperties;
}

export const CONEX_MARCA = { 1: '#81ABFA', 2: '#CDDEFD' };
/** Formas de fundo nos apps: quase no tom do fundo, no claro e no escuro (index.css) */
export const CONEX_FUNDO = { 1: 'var(--conex-fundo-1)', 2: 'var(--conex-fundo-2)' };

export const Conexoes: React.FC<ConexoesProps> = ({
  size: s,
  cols,
  rows,
  tone1,
  tone2 = [],
  colors = CONEX_MARCA,
  className,
  style,
}) => {
  const r = s * 0.3;
  const cells = new Map<string, 1 | 2>();
  tone2.forEach(([x, y]) => cells.set(`${x},${y}`, 2));
  tone1.forEach(([x, y]) => cells.set(`${x},${y}`, 1));
  const get = (x: number, y: number) => cells.get(`${x},${y}`);

  const ponte = `M0 ${-r} A${r} ${r} 0 0 1 ${-r} 0 L${-r} ${r} L0 ${r} A${r} ${r} 0 0 1 ${r} 0 L${r} ${-r} Z`;
  const layers: Record<1 | 2, React.ReactNode[]> = { 1: [], 2: [] };

  cells.forEach((t, key) => {
    const [x, y] = key.split(',').map(Number);
    layers[t].push(<rect key={`b${key}`} x={x * s} y={y * s} width={s} height={s} rx={r} style={{ fill: colors[t] }} />);
    ([[1, -1], [1, 1]] as const).forEach(([dx, dy]) => {
      const o = get(x + dx, y + dy);
      if (!o) return;
      const tone = o === t ? t : 2;
      const px = (x + 1) * s;
      const py = dy < 0 ? y * s : (y + 1) * s;
      layers[tone].push(
        <path
          key={`p${key}${dy}`}
          d={ponte}
          style={{ fill: colors[tone] }}
          transform={`translate(${px} ${py})${dy > 0 ? ' scale(-1 1)' : ''}`}
        />
      );
    });
    if (get(x + 1, y) === t) {
      layers[t].push(<rect key={`h${key}`} x={(x + 1) * s - r} y={y * s} width={2 * r} height={s} style={{ fill: colors[t] }} />);
    }
    if (get(x, y + 1) === t) {
      layers[t].push(<rect key={`v${key}`} x={x * s} y={(y + 1) * s - r} width={s} height={2 * r} style={{ fill: colors[t] }} />);
    }
  });

  return (
    <svg viewBox={`0 0 ${cols * s} ${rows * s}`} className={className} style={style} aria-hidden="true" focusable="false">
      <g>{layers[2]}</g>
      <g>{layers[1]}</g>
    </svg>
  );
};

/**
 * Formas de fundo nos apps: dois grupos em cantos opostos (superior direito,
 * logo abaixo do header, e inferior esquerdo), fixos na janela, acima da grade
 * de pontos e abaixo de tudo. No mobile, só o grupo de cima, menor.
 */
export const FormasDeFundo: React.FC = () => (
  <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
    <Conexoes
      size={128}
      cols={3}
      rows={2}
      tone1={[[1, 0], [0, 1]]}
      tone2={[[2, 1]]}
      colors={CONEX_FUNDO}
      className="absolute top-16 -right-[120px] w-[300px] sm:top-24 sm:-right-[150px] sm:w-[520px]"
    />
    <Conexoes
      size={96}
      cols={3}
      rows={2}
      tone1={[[0, 0], [1, 1]]}
      tone2={[[2, 0]]}
      colors={CONEX_FUNDO}
      className="absolute -bottom-10 hidden sm:block sm:-left-[110px] lg:left-[calc(16rem-110px)] w-[440px]"
    />
  </div>
);

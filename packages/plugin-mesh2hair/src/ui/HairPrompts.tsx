import { useRef, useState } from 'react';
import { Check, ChevronDown, Copy, Download } from 'lucide-react';
import { useI18n } from '../i18n';

const views = ['front', 'left', 'back'];
const examples = ['braid', 'tails'];
const images = import.meta.glob('./examples/*.jpg', { eager: true, import: 'default' }) as Record<string, string>;
const imageFor = (style: string, view: string) => images[`./examples/${style}-${view}.jpg`];

const labels = {
  en: {
    title: 'No model yet? Start with a prompt',
    names: ['Single braid', 'Twin ponytails'],
    angles: ['Front', 'Left profile', 'Back'],
    heading: 'Image prompt',
    copy: 'Copy prompt', copied: 'Copied', manual: 'Press Ctrl+C or ⌘C to copy',
    hint: 'Edit the hairstyle or use these three images directly.',
    next: 'In Tripo, add the three views separately. Generate the mesh and texture, then load the textured GLB here.',
    download: 'Download',
    reset: 'Reset prompt',
    styles: [
      'One thick chestnut three-strand braid down the center of the back. Sweep the hair back into a cyan cuff at ear height. Show eight alternating crossovers, a smaller cyan cuff near the tip and a short loose tassel. Leave a gap between the braid and neck. Hide the braid behind the head in front view.',
      'Two loose chestnut ponytails, one above each ear, with a precise center part and matching cyan hair ties. Each tail falls in a gentle S wave to the shoulder. Keep clear gaps between hair and neck. No braids. The near tail hides the far one in profile.',
    ],
    frame: 'Create a 3:1 turnaround sheet. Three equal square panels, left to right — front, exact profile facing left, back. Same faceless mannequin with bright chroma green head, ears, neck and shoulders. Identical hairstyle, scale and lighting in every view. Realistic smooth strands, soft studio light, white background. Keep the bust and all hair inside each panel with white margins. No text or dividers.',
  },
  ru: {
    title: 'Нет модели? Начните с промпта',
    names: ['Одна коса', 'Два хвоста'],
    angles: ['Анфас', 'Профиль влево', 'Сзади'],
    heading: 'Промпт для генерации изображения',
    copy: 'Скопировать промпт', copied: 'Скопировано', manual: 'Нажмите Ctrl+C или ⌘C',
    hint: 'Измените описание причёски или скачайте три готовых ракурса.',
    next: 'В Tripo загрузите каждый ракурс отдельно. Создайте меш и текстуру, затем откройте здесь GLB с текстурой.',
    download: 'Скачать',
    reset: 'Вернуть исходный текст',
    styles: [
      'Одна толстая каштановая коса из трёх прядей по центру спины. Волосы гладко зачёсаны назад и собраны бирюзовым кольцом на уровне ушей. Восемь чётких чередующихся переплетений, второе кольцо у кончика и короткая свободная кисточка. Между косой и шеей оставь просвет. В анфас коса скрыта за головой.',
      'Два свободных каштановых хвоста над ушами. Прямой центральный пробор и одинаковые бирюзовые резинки. Хвосты спускаются до плеч плавной S-образной волной. Между хвостами и шеей оставь просветы. Без плетения. В профиль ближний хвост закрывает дальний.',
    ],
    frame: 'Сделай лист в пропорции 3:1. Три одинаковых квадрата слева направо — анфас, строгий профиль лицом влево, вид сзади. Один манекен без черт лица. Голова, уши, шея и плечи ярко-зелёные под хромакей. Сохрани причёску, масштаб и свет во всех видах. Реалистичные гладкие пряди, мягкий студийный свет, белый фон. Помести бюст и все волосы целиком внутри каждого квадрата с белыми полями. Без текста и разделителей.',
  },
};

function PromptEditor({ text, initial }: { text: typeof labels.en; initial: string }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState(initial);
  const [status, setStatus] = useState<'copy' | 'copied' | 'manual'>('copy');
  function update(next: string) {
    setValue(next);
    setStatus('copy');
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setStatus('copied');
    } catch {
      field.current?.focus();
      field.current?.select();
      setStatus('manual');
    }
  }
  return <div className="flex flex-col gap-2 min-w-0">
    <label className="text-sm font-medium">{text.heading}
      <textarea ref={field} value={value} onChange={event => update(event.target.value)}
        className="block mt-2 w-full min-h-36 resize-y rounded-md bg-[#101216] p-3 text-[13px] leading-5 text-[#d3d8e2] font-normal border border-white/10 focus:outline-orange-400" />
    </label>
    <div className="flex gap-3 flex-wrap items-center">
      <button type="button" disabled={!value.trim()} onClick={copy} aria-live="polite"
        className="inline-flex items-center gap-2 rounded-md px-3 py-2 bg-[#f58220] hover:bg-orange-300 text-black font-semibold text-xs cursor-pointer disabled:opacity-50">
        {status === 'copied' ? <Check size={15}/> : <Copy size={15}/>}{text[status]}
      </button>
      {value !== initial && <button type="button" onClick={() => update(initial)} className="text-xs underline cursor-pointer">{text.reset}</button>}
    </div>
  </div>;
}

export function HairPrompts() {
  const { locale } = useI18n();
  const text = locale === 'ru' ? labels.ru : labels.en;
  const [selected, select] = useState(0);
  const style = examples[selected];
  return <details className="group rounded-lg bg-[#1b1e25] border border-white/10 text-white">
    <summary className="flex items-center gap-3 p-3 cursor-pointer list-none hover:bg-white/5">
      <span className="flex -space-x-1.5 shrink-0">{examples.map(id =>
        <img key={id} src={imageFor(id,'back')} alt="" className="size-9 rounded-md border-2 border-[#1b1e25]"/>)}</span>
      <span className="text-sm font-semibold">{text.title}</span>
      <ChevronDown size={18} className="ml-auto shrink-0 text-orange-400 group-open:rotate-180"/>
    </summary>
    <div className="grid gap-5 lg:grid-cols-2 p-4 border-t border-white/10">
      <div className="flex flex-col gap-3">
        <div className="flex gap-2">{examples.map((id,i)=>
          <button key={id} type="button" aria-pressed={i===selected} onClick={()=>select(i)}
            className="px-3 py-1.5 text-xs rounded-md border border-white/15 cursor-pointer aria-pressed:border-orange-400 aria-pressed:text-orange-300">{text.names[i]}</button>)}</div>
        <p className="text-xs text-[#b8c0ce]">{text.hint}</p>
        <div className="grid grid-cols-3 gap-2">{views.map((view,i)=>
          <a key={view} href={imageFor(style,view)} download={style+'-'+view+'.jpg'}
            aria-label={text.download+' — '+text.names[selected]+', '+text.angles[i]}
            className="text-xs text-[#d3d8e2] hover:text-orange-300">
            <img className="rounded-md aspect-square w-full" src={imageFor(style,view)} alt={text.names[selected]+' — '+text.angles[i]}/>
            <span className="flex gap-1 items-center mt-1.5"><Download size={13} className="shrink-0"/>{text.angles[i]}</span>
          </a>)}</div>
      </div>
      <div>{examples.map((id,i)=><div key={id+locale} hidden={selected!==i}>
        <PromptEditor text={text} initial={text.styles[i]+'\n\n'+text.frame}/>
      </div>)}</div>
      <p className="lg:col-span-2 text-[13px] text-[#c8d0dc]">{text.next}</p>
    </div>
  </details>;
}

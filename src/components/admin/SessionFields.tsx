import { AInput, ASelect } from "./ui";

/** Room, instructor, date, time, length and seats – shared by "new" and "edit". */
export function SessionFields({
  prefix, rooms, instructors, v,
}: {
  prefix: string;
  rooms: { id: string; name: string; capacity: number }[];
  instructors: { id: string; name: string }[];
  v?: { roomId: string; instructorId: string | null; date: string; time: string; durationMin: number; capacity: number };
}) {
  return (
    <>
      <ASelect id={`${prefix}-room`} name="roomId" label="Зала" defaultValue={v?.roomId} options={rooms.map((r) => [r.id, `${r.name} (до ${r.capacity})`] as const)} />
      <ASelect id={`${prefix}-instr`} name="instructorId" label="Инструктор" defaultValue={v?.instructorId ?? ""} options={[["", "– без инструктор –"], ...instructors.map((i) => [i.id, i.name] as const)]} />
      <AInput id={`${prefix}-date`} name="date" label="Дата" type="date" required defaultValue={v?.date} />
      <AInput id={`${prefix}-time`} name="time" label="Начален час" type="time" required step={300} defaultValue={v?.time} />
      <AInput id={`${prefix}-dur`} name="durationMin" label="Продължителност (минути)" type="number" min={15} max={720} required defaultValue={v?.durationMin ?? 60} />
      <AInput id={`${prefix}-cap`} name="capacity" label="Места" type="number" min={1} max={500} required defaultValue={v?.capacity ?? 15} />
    </>
  );
}

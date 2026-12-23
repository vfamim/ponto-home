import { ui } from '@/components/ui';

interface DateRangePickerProps {
  dateFrom: string;
  dateTo: string;
  onDateFromChange: (value: string) => void;
  onDateToChange: (value: string) => void;
}

export function DateRangePicker({ dateFrom, dateTo, onDateFromChange, onDateToChange }: DateRangePickerProps) {
  return (
    <>
      <label className="min-w-44 flex-1 lg:max-w-48">
        <span className={ui.label}>De</span>
        <input type="date" value={dateFrom} onChange={(e) => onDateFromChange(e.target.value)} className={ui.field} />
      </label>
      <label className="min-w-44 flex-1 lg:max-w-48">
        <span className={ui.label}>Até</span>
        <input type="date" value={dateTo} onChange={(e) => onDateToChange(e.target.value)} className={ui.field} />
      </label>
    </>
  );
}

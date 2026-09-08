import React, { useState } from 'react';
import { Task } from '../../types/index.ts';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon } from 'lucide-react';

interface TaskCalendarViewProps {
  tasks: Task[];
  onSelectTask: (task: Task) => void;
}

export const TaskCalendarView: React.FC<TaskCalendarViewProps> = ({ tasks, onSelectTask }) => {
  const { projects } = useWorkspace();

  const [currentDate, setCurrentDate] = useState(new Date());

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const prevMonth = () => {
    setCurrentDate(new Date(year, month - 1, 1));
  };

  const nextMonth = () => {
    setCurrentDate(new Date(year, month + 1, 1));
  };

  const goToToday = () => {
    setCurrentDate(new Date());
  };

  const monthNames = [
    'Janeiro',
    'Fevereiro',
    'Março',
    'Abril',
    'Maio',
    'Junho',
    'Julho',
    'Agosto',
    'Setembro',
    'Outubro',
    'Novembro',
    'Dezembro',
  ];

  const daysOfWeek = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

  // Days in current month
  const firstDayIndex = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPrevMonth = new Date(year, month, 0).getDate();

  const calendarDays: {
    dayNumber: number;
    isCurrentMonth: boolean;
    dateString: string;
  }[] = [];

  // Previous month trailing days
  for (let i = firstDayIndex - 1; i >= 0; i--) {
    const d = daysInPrevMonth - i;
    const prevMonthDate = new Date(year, month - 1, d);
    calendarDays.push({
      dayNumber: d,
      isCurrentMonth: false,
      dateString: prevMonthDate.toISOString().split('T')[0],
    });
  }

  // Current month days
  for (let d = 1; d <= daysInMonth; d++) {
    const curDate = new Date(year, month, d);
    // Format YYYY-MM-DD
    const pad = (n: number) => n.toString().padStart(2, '0');
    const dateString = `${year}-${pad(month + 1)}-${pad(d)}`;
    calendarDays.push({
      dayNumber: d,
      isCurrentMonth: true,
      dateString,
    });
  }

  // Next month leading days to complete grid to 35 or 42
  const remainingCells = 42 - calendarDays.length;
  for (let d = 1; d <= remainingCells; d++) {
    const nextMonthDate = new Date(year, month + 1, d);
    const pad = (n: number) => n.toString().padStart(2, '0');
    const nextMonthNum = (month + 2) > 12 ? 1 : month + 2;
    const nextYearNum = (month + 2) > 12 ? year + 1 : year;
    const dateString = `${nextYearNum}-${pad(nextMonthNum)}-${pad(d)}`;
    calendarDays.push({
      dayNumber: d,
      isCurrentMonth: false,
      dateString,
    });
  }

  const todayStr = new Date().toISOString().split('T')[0];

  const getProjectColor = (projId: string) => {
    return projects.find((p) => p.id === projId)?.color || '#6366f1';
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200/80 shadow-2xs overflow-hidden">
      {/* Calendar Header Navigation */}
      <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50">
        <div className="flex items-center gap-2">
          <CalendarIcon className="w-5 h-5 text-indigo-600" />
          <h3 className="text-base font-bold text-slate-900 capitalize">
            {monthNames[month]} {year}
          </h3>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={goToToday}
            className="px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200/70 rounded-lg border border-slate-200 bg-white transition-colors"
          >
            Hoje
          </button>
          <button
            type="button"
            onClick={prevMonth}
            className="p-1.5 text-slate-600 hover:bg-slate-200/70 rounded-lg transition-colors border border-slate-200 bg-white"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={nextMonth}
            className="p-1.5 text-slate-600 hover:bg-slate-200/70 rounded-lg transition-colors border border-slate-200 bg-white"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Weekday Labels */}
      <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center text-xs font-bold text-slate-500 py-2">
        {daysOfWeek.map((day, idx) => (
          <div key={idx}>{day}</div>
        ))}
      </div>

      {/* Calendar Cells Grid */}
      <div className="grid grid-cols-7 divide-x divide-y divide-slate-100 min-h-[550px]">
        {calendarDays.map((cell, idx) => {
          const isToday = cell.dateString === todayStr;

          // Tasks that either start on this date or have due date on this date
          const dayTasks = tasks.filter(
            (t) => t.dueDate === cell.dateString || t.startDate === cell.dateString
          );

          return (
            <div
              key={idx}
              className={`p-1.5 min-h-[95px] transition-colors flex flex-col ${
                !cell.isCurrentMonth
                  ? 'bg-slate-50/50 text-slate-300'
                  : isToday
                  ? 'bg-indigo-50/20'
                  : 'bg-white hover:bg-slate-50/30'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span
                  className={`text-xs font-semibold w-6 h-6 flex items-center justify-center rounded-full ${
                    isToday
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : cell.isCurrentMonth
                      ? 'text-slate-800'
                      : 'text-slate-400'
                  }`}
                >
                  {cell.dayNumber}
                </span>

                {dayTasks.length > 0 && (
                  <span className="text-[10px] text-slate-400 font-mono">
                    {dayTasks.length} {dayTasks.length === 1 ? 'item' : 'itens'}
                  </span>
                )}
              </div>

              {/* Day Tasks List */}
              <div className="space-y-1 flex-1 overflow-y-auto">
                {dayTasks.slice(0, 3).map((task) => {
                  const projColor = getProjectColor(task.projectId);
                  const isDueDate = task.dueDate === cell.dateString;

                  return (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => onSelectTask(task)}
                      className="w-full text-left p-1 rounded-md text-[11px] font-medium border border-slate-200/70 bg-white hover:border-indigo-400 shadow-2xs transition-all flex items-center gap-1.5 truncate group"
                    >
                      <span
                        className="w-2 h-2 rounded-full flex-shrink-0"
                        style={{ backgroundColor: projColor }}
                      />
                      <span className="truncate text-slate-800 group-hover:text-indigo-600">
                        {task.title}
                      </span>
                      {isDueDate && (
                        <span className="text-[9px] font-bold text-rose-500 uppercase ml-auto">
                          Prazo
                        </span>
                      )}
                    </button>
                  );
                })}

                {dayTasks.length > 3 && (
                  <span className="text-[10px] text-indigo-600 font-semibold pl-1 block">
                    +{dayTasks.length - 3} mais
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

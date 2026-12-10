import React, { useState, useEffect, useRef } from 'react';
import {
  Task,
  Subtask,
  TaskComment,
  ActivityLog,
  TaskStatus,
  PriorityLevel,
  TaskAttachment,
  WorkspaceMember,
  ROLE_LABELS,
} from '../../types/index.ts';
import { useProjectStatuses } from '../../hooks/useTaskStatuses.ts';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useAuth } from '../../contexts/AuthContext.tsx';
import { useNotifications } from '../../contexts/NotificationContext.tsx';
import { dbService } from '../../firebase/dbService.ts';
import { aiService, AISubtaskSuggestion } from '../../services/aiService.ts';
import { formatCalendarDate, isCalendarDateBefore } from '../../utils/dateUtils.ts';
import { resolveMemberName } from '../../utils/memberName.ts';
import { Modal } from '../ui/Modal.tsx';
import { StatusSelect } from './StatusSelect.tsx';
import { WorkflowPanel } from './WorkflowPanel.tsx';
import { canManageProjectWorkflow, stageIndex, workflowProgress } from '../../utils/workflow.ts';
import { TagPicker } from './TagPicker.tsx';
import { CommentText, extractMentionedMemberIds } from './CommentText.tsx';
import { MentionAutocomplete } from './MentionAutocomplete.tsx';
import { PriorityBadge, StatusBadge } from '../ui/Badge.tsx';
import { ProgressBar } from '../ui/ProgressBar.tsx';
import { Avatar } from '../ui/Avatar.tsx';
import {
  Clock,
  Sparkles,
  Plus,
  Trash2,
  CheckCircle,
  Circle,
  MessageSquare,
  History,
  Paperclip,
  Send,
  Check,
  X,
  Upload,
  Copy,
  ExternalLink,
  Pencil,
  Bold,
  Italic,
  Underline,
  List,
  Flag,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  UserRound,
  CalendarDays,
  CalendarClock,
  ChartNoAxesColumnIncreasing,
} from 'lucide-react';

// Cores dos badges de prioridade da subtarefa, coerentes com PriorityBadge (Badge.tsx).
const SUBTASK_PRIORITY_CHIP_STYLES: Record<PriorityLevel, string> = {
  Baixa: 'bg-slate-100 text-slate-600 border-slate-200',
  Média: 'bg-blue-100 text-blue-700 border-blue-200',
  Alta: 'bg-orange-100 text-orange-700 border-orange-200',
  Urgente: 'bg-red-100 text-red-700 border-red-200',
};

// Cor do ícone de bandeira da prioridade no cabeçalho (discreta, mesma família de cores).
const PRIORITY_ICON_COLORS: Record<PriorityLevel, string> = {
  Baixa: 'text-slate-400',
  Média: 'text-blue-500',
  Alta: 'text-orange-500',
  Urgente: 'text-red-600',
};

// Abas do painel lateral recolhível. 'subtasks' continua aceito em
// initialTab (compatibilidade com App.tsx), mas subtarefas agora ficam sempre
// visíveis na área principal.
type PanelTab = 'comments' | 'attachments' | 'history';

// Preferência do painel lateral (aberto/fechado), lembrada por navegador.
const PANEL_OPEN_STORAGE_KEY = 'prisma_task_detail_panel_open';

function readPanelOpenPreference(): boolean {
  try {
    return localStorage.getItem(PANEL_OPEN_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

// Layout lado a lado (painel recolhível) só a partir do breakpoint lg (1024px).
function useIsLargeScreen(): boolean {
  const query = '(min-width: 1024px)';
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : true
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);
  return matches;
}

interface TaskDetailModalProps {
  taskId: string | null;
  isOpen: boolean;
  initialTab?: 'subtasks' | 'comments' | 'attachments' | 'history';
  onClose: () => void;
}

export const TaskDetailModal: React.FC<TaskDetailModalProps> = ({
  taskId,
  isOpen,
  initialTab,
  onClose,
}) => {
  const { tasks, projects, members, updateTask, deleteTask, duplicateTask, userRole, getTaskWorkflow } = useWorkspace();
  const { user } = useAuth();
  const { showToast } = useNotifications();

  const currentTask = tasks.find((t) => t.id === taskId);
  const project = projects.find((p) => p.id === currentTask?.projectId);
  // Status do projeto da tarefa
  const { isDone: isDoneStatus, initialStatus } = useProjectStatuses(currentTask?.projectId);

  // Local editable states
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<TaskStatus>('');
  const [priority, setPriority] = useState<PriorityLevel>('Média');
  const [assigneeId, setAssigneeId] = useState<string>('');
  const [startDate, setStartDate] = useState<string>('');
  const [dueDate, setDueDate] = useState<string>('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [collaboratorIds, setCollaboratorIds] = useState<string[]>([]);

  // Subtasks, comments, logs
  const [subtasks, setSubtasks] = useState<Subtask[]>([]);
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [newSubtaskPriority, setNewSubtaskPriority] = useState<PriorityLevel>('Média');
  const [newSubtaskAssigneeId, setNewSubtaskAssigneeId] = useState<string>('');
  const [newSubtaskDueDate, setNewSubtaskDueDate] = useState<string>('');
  const [editingSubtaskId, setEditingSubtaskId] = useState<string | null>(null);
  const [editingSubtaskTitle, setEditingSubtaskTitle] = useState('');
  // Controla qual propriedade (prioridade/responsável/prazo) de qual subtarefa
  // está em modo de edição — no estado normal, cada uma é exibida como badge.
  const [editingSubtaskField, setEditingSubtaskField] = useState<{
    id: string;
    field: 'priority' | 'assigneeId' | 'dueDate';
  } | null>(null);
  const [comments, setComments] = useState<TaskComment[]>([]);
  const [newCommentText, setNewCommentText] = useState('');
  const commentTextareaRef = useRef<HTMLTextAreaElement>(null);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionStart, setMentionStart] = useState(0);
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [attachments, setAttachments] = useState<TaskAttachment[]>([]);

  // AI states
  const [aiGeneratingSubtasks, setAiGeneratingSubtasks] = useState(false);
  const [suggestedSubtasks, setSuggestedSubtasks] = useState<AISubtaskSuggestion[]>([]);
  const [aiEnhancingDescription, setAiEnhancingDescription] = useState(false);

  // Aba ativa do painel lateral e estado aberto/fechado do painel
  const [activeTab, setActiveTab] = useState<PanelTab>('comments');
  const [panelOpen, setPanelOpen] = useState<boolean>(readPanelOpenPreference);
  const isLargeScreen = useIsLargeScreen();

  useEffect(() => {
    try {
      localStorage.setItem(PANEL_OPEN_STORAGE_KEY, String(panelOpen));
    } catch {
      // Sem armazenamento disponível: a preferência vale só nesta sessão.
    }
  }, [panelOpen]);

  // Load task data
  useEffect(() => {
    if (currentTask) {
      setTitle(currentTask.title || '');
      setDescription(currentTask.description || '');
      setStatus(currentTask.status || initialStatus || '');
      setPriority(currentTask.priority || 'Média');
      setAssigneeId(currentTask.assigneeId || '');
      setStartDate(currentTask.startDate || '');
      setDueDate(currentTask.dueDate || '');
      setSelectedTags(currentTask.tags || []);
      setCollaboratorIds(currentTask.collaboratorIds || []);
      setAttachments(currentTask.attachments || []);

      // Load subtasks, comments, logs
      loadDetails(currentTask.id);
    }
  }, [currentTask]);

  // Define a aba inicial apenas quando o modal é aberto para uma tarefa
  // (não a cada atualização de currentTask, para não sobrescrever a navegação do usuário).
  useEffect(() => {
    if (isOpen && taskId) {
      if (initialTab && initialTab !== 'subtasks') {
        // Ex.: notificação de menção abre direto em Comentários — garante o painel visível.
        setActiveTab(initialTab);
        setPanelOpen(true);
      } else {
        setActiveTab('comments');
      }
    }
  }, [isOpen, taskId]);

  const loadDetails = async (id: string) => {
    const [subList, commList, logList] = await Promise.all([
      dbService.getSubtasks(id, currentTask?.workspaceId),
      dbService.getComments(id, currentTask?.workspaceId),
      dbService.getActivityLogs(id, currentTask?.workspaceId),
    ]);
    setSubtasks(subList);
    setComments(commList);
    setLogs(logList);
  };

  if (!isOpen || !currentTask) return null;

  // Auto-save changes to Task
  const handleFieldChange = async (fields: Partial<Task>) => {
    await updateTask(currentTask.id, fields);
  };

  // Fluxo de etapas (P-002): status e responsável passam pelo servidor, que
  // pode recusar. Depois da tentativa, os campos voltam ao valor gravado (se
  // a mudança foi aceita, a tarefa atualizada os sobrescreve em seguida).
  const inWorkflow = !!currentTask.workflow;
  const canReassignInWorkflow = canManageProjectWorkflow({ role: userRole, isLead: project?.leadId === user?.uid });
  const handleGuardedChange = async (fields: Partial<Task>) => {
    await handleFieldChange(fields);
    if (inWorkflow) {
      setStatus(currentTask.status);
      setAssigneeId(currentTask.assigneeId || '');
    }
  };

  // Subtask actions
  const author = user ? { uid: user.uid, displayName: user.displayName || user.email } : undefined;

  const handleAddSubtask = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!newSubtaskTitle.trim()) return;

    const assigneeMember = members.find((m) => m.userId === newSubtaskAssigneeId);
    const newSubtaskData: Omit<Subtask, 'id' | 'createdAt'> = {
      taskId: currentTask.id,
      workspaceId: currentTask.workspaceId,
      projectId: currentTask.projectId,
      title: newSubtaskTitle.trim(),
      status: 'Pendente',
      priority: newSubtaskPriority,
    };
    // Evita gravar campos opcionais como `undefined` no Firestore.
    if (newSubtaskAssigneeId) {
      newSubtaskData.assigneeId = newSubtaskAssigneeId;
      newSubtaskData.assigneeName = assigneeMember?.displayName || '';
    }
    if (newSubtaskDueDate) {
      newSubtaskData.dueDate = newSubtaskDueDate;
    }

    try {
      await dbService.createSubtask(newSubtaskData, author);

      setNewSubtaskTitle('');
      setNewSubtaskPriority('Média');
      setNewSubtaskAssigneeId('');
      setNewSubtaskDueDate('');
      loadDetails(currentTask.id);
      showToast('Subtarefa adicionada', 'success');
    } catch (err) {
      showToast('Erro ao adicionar subtarefa.', 'error');
    }
  };

  const handleToggleSubtask = async (sub: Subtask) => {
    const nextStatus = sub.status === 'Concluído' ? 'Pendente' : 'Concluído';
    await dbService.toggleSubtask(sub.id, nextStatus, author);
    loadDetails(currentTask.id);
  };

  const handleDeleteSubtask = async (subId: string) => {
    await dbService.deleteSubtask(subId, author);
    loadDetails(currentTask.id);
    showToast('Subtarefa removida', 'info');
  };

  const handleStartEditSubtask = (sub: Subtask) => {
    setEditingSubtaskId(sub.id);
    setEditingSubtaskTitle(sub.title);
  };

  const handleCancelEditSubtask = () => {
    setEditingSubtaskId(null);
    setEditingSubtaskTitle('');
  };

  const handleSaveEditSubtask = async (subId: string) => {
    const title = editingSubtaskTitle.trim();
    setEditingSubtaskId(null);
    if (!title) return;

    await dbService.updateSubtask(subId, { title }, author);
    loadDetails(currentTask.id);
    showToast('Subtarefa atualizada', 'success');
  };

  const handleChangeSubtaskPriority = async (subId: string, newPriority: PriorityLevel) => {
    await dbService.updateSubtask(subId, { priority: newPriority }, author);
    loadDetails(currentTask.id);
  };

  const handleChangeSubtaskAssignee = async (subId: string, newAssigneeId: string) => {
    const member = members.find((m) => m.userId === newAssigneeId);
    await dbService.updateSubtask(
      subId,
      { assigneeId: newAssigneeId, assigneeName: member?.displayName || '' },
      author
    );
    loadDetails(currentTask.id);
  };

  const handleChangeSubtaskDueDate = async (subId: string, newDueDate: string) => {
    await dbService.updateSubtask(subId, { dueDate: newDueDate }, author);
    loadDetails(currentTask.id);
  };

  // AI Subtasks Generation
  const handleGenerateAISubtasks = async () => {
    setAiGeneratingSubtasks(true);
    try {
      const suggestions = await aiService.generateSubtasks(
        title,
        description,
        project?.name
      );
      setSuggestedSubtasks(suggestions);
      showToast('Sugestões da IA geradas com sucesso!', 'success');
    } catch (err: any) {
      showToast('Erro ao gerar subtarefas com IA', 'error');
    } finally {
      setAiGeneratingSubtasks(false);
    }
  };

  const handleAcceptAISubtask = async (suggestion: AISubtaskSuggestion) => {
    try {
      await dbService.createSubtask(
        {
          taskId: currentTask.id,
          workspaceId: currentTask.workspaceId,
          projectId: currentTask.projectId,
          title: suggestion.title,
          status: 'Pendente',
          priority: suggestion.priority,
        },
        author
      );
      setSuggestedSubtasks((prev) => prev.filter((s) => s.title !== suggestion.title));
      loadDetails(currentTask.id);
      showToast(`Subtarefa "${suggestion.title}" adicionada!`, 'success');
    } catch (err) {
      showToast('Erro ao adicionar subtarefa.', 'error');
    }
  };

  const handleAcceptAllAISubtasks = async () => {
    try {
      for (const sug of suggestedSubtasks) {
        await dbService.createSubtask(
          {
            taskId: currentTask.id,
            workspaceId: currentTask.workspaceId,
            projectId: currentTask.projectId,
            title: sug.title,
            status: 'Pendente',
            priority: sug.priority,
          },
          author
        );
      }
      setSuggestedSubtasks([]);
      loadDetails(currentTask.id);
      showToast('Todas as sugestões foram adicionadas!', 'success');
    } catch (err) {
      // Algumas subtarefas podem já ter sido persistidas antes da falha;
      // recarrega os detalhes para refletir o que de fato foi salvo.
      loadDetails(currentTask.id);
      showToast('Erro ao adicionar as subtarefas sugeridas.', 'error');
    }
  };

  // AI Description Enhancement
  const handleEnhanceDescription = async () => {
    setAiEnhancingDescription(true);
    try {
      const enhanced = await aiService.enhanceTaskDescription(title, description, project?.name);
      setDescription(enhanced);
      await handleFieldChange({ description: enhanced });
      showToast('Descrição estruturada pela IA!', 'success');
    } catch (err) {
      showToast('Erro ao aprimorar descrição', 'error');
    } finally {
      setAiEnhancingDescription(false);
    }
  };

  // Comments
  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = newCommentText.trim();
    if (!text || !user) return;

    await dbService.addComment({
      taskId: currentTask.id,
      workspaceId: currentTask.workspaceId,
      userId: user.uid,
      userName: user.displayName || user.email,
      userPhoto: user.photoURL,
      text,
    });

    // Notifica os membros mencionados (@Nome), exceto o próprio autor
    const mentionedIds = extractMentionedMemberIds(text, members, user.uid);
    for (const memberId of mentionedIds) {
      const mentioned = members.find((m) => m.userId === memberId);
      if (!mentioned) continue;
      try {
        await dbService.createNotification({
          userId: mentioned.userId,
          workspaceId: currentTask.workspaceId,
          title: 'Você foi mencionado em um comentário',
          message: `${user.displayName || user.email} mencionou você em "${currentTask.title}": "${
            text.length > 80 ? `${text.slice(0, 80)}...` : text
          }"`,
          type: 'mention',
          taskId: currentTask.id,
          projectId: currentTask.projectId,
          createdBy: user.uid,
        });
      } catch (err) {
        console.warn('Erro ao notificar menção:', err);
      }
    }

    setNewCommentText('');
    setMentionQuery(null);
    setActiveTab('comments');
    loadDetails(currentTask.id);
    showToast('Comentário publicado', 'success');
  };

  const handleDeleteComment = async (commId: string) => {
    await dbService.deleteComment(commId, author);
    loadDetails(currentTask.id);
    showToast('Comentário excluído', 'info');
  };

  // Detecta um "@algo" sendo digitado imediatamente antes do cursor para abrir o autocomplete
  const handleCommentTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    const cursorPos = e.target.selectionStart;
    setNewCommentText(value);

    const uptoCursor = value.slice(0, cursorPos);
    const match = uptoCursor.match(/(?:^|\s)@([^\s@]*)$/);
    if (match) {
      setMentionQuery(match[1]);
      setMentionStart(cursorPos - match[1].length - 1);
    } else {
      setMentionQuery(null);
    }
  };

  const handleCommentKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape' && mentionQuery !== null) {
      // Fecha só o autocomplete, sem fechar o modal inteiro
      e.stopPropagation();
      setMentionQuery(null);
    }
  };

  const handleSelectMention = (member: WorkspaceMember) => {
    if (mentionQuery === null) return;
    const before = newCommentText.slice(0, mentionStart);
    const after = newCommentText.slice(mentionStart + 1 + mentionQuery.length);
    const insertion = `@${member.displayName} `;
    const updated = `${before}${insertion}${after}`;
    setNewCommentText(updated);
    setMentionQuery(null);

    requestAnimationFrame(() => {
      const el = commentTextareaRef.current;
      if (el) {
        const pos = (before + insertion).length;
        el.focus();
        el.setSelectionRange(pos, pos);
      }
    });
  };

  // Envolve a seleção atual do textarea com marcadores de formatação (**, __, *)
  const applyCommentInlineFormat = (marker: string) => {
    const el = commentTextareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = newCommentText.slice(start, end) || 'texto';
    const updated = `${newCommentText.slice(0, start)}${marker}${selected}${marker}${newCommentText.slice(end)}`;
    setNewCommentText(updated);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + marker.length, start + marker.length + selected.length);
    });
  };

  // Transforma as linhas selecionadas em itens de lista ("- item")
  const applyCommentListFormat = () => {
    const el = commentTextareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = newCommentText.slice(start, end) || 'item';
    const formatted = selected
      .split('\n')
      .map((l) => (l.startsWith('- ') ? l : `- ${l}`))
      .join('\n');
    const updated = `${newCommentText.slice(0, start)}${formatted}${newCommentText.slice(end)}`;
    setNewCommentText(updated);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start, start + formatted.length);
    });
  };

  // Attachments
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const newAttachments: TaskAttachment[] = Array.from(files).map((file: File) => ({
      id: 'att_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      name: file.name,
      size: `${(file.size / 1024).toFixed(1)} KB`,
      type: file.type || 'file',
      url: URL.createObjectURL(file),
      uploadedAt: new Date().toISOString(),
    }));

    const updated = [...attachments, ...newAttachments];
    setAttachments(updated);
    handleFieldChange({ attachments: updated });
    showToast(`${files.length} arquivo(s) anexado(s)`, 'success');
  };

  const handleDuplicate = async () => {
    await duplicateTask(currentTask.id);
    onClose();
  };

  const handleDelete = async () => {
    if (confirm('Tem certeza que deseja excluir esta tarefa?')) {
      await deleteTask(currentTask.id);
      onClose();
    }
  };

  // Calculate Subtask Progress
  const totalSubtasks = subtasks.length;
  const completedSubtasks = subtasks.filter((s) => s.status === 'Concluído').length;
  // Tarefa no fluxo de etapas: progresso pelas etapas (sem subtarefas).
  const taskFlow = getTaskWorkflow(currentTask);
  const flowStageIdx = taskFlow && currentTask.workflow ? stageIndex(taskFlow, currentTask.workflow.stageId) : -1;
  const flowStagesDone = currentTask.workflow?.state === 'done' ? taskFlow?.stages.length ?? 0 : Math.max(0, flowStageIdx);
  const calculatedProgress = taskFlow
    ? workflowProgress(taskFlow, currentTask.workflow!.stageId, currentTask.workflow!.state)
    : totalSubtasks > 0
      ? Math.round((completedSubtasks / totalSubtasks) * 100)
      : isDoneStatus(status)
        ? 100
        : 0;

  // Abas do painel lateral (Comentários, Anexos, Histórico) com contadores.
  const panelTabs: { key: PanelTab; label: string; icon: React.ElementType; count: number }[] = [
    { key: 'comments', label: 'Comentários', icon: MessageSquare, count: comments.length },
    { key: 'attachments', label: 'Anexos', icon: Paperclip, count: attachments.length },
    { key: 'history', label: 'Histórico', icon: History, count: logs.length },
  ];

  // Classes compartilhadas pelos chips de propriedade do cabeçalho (ícone + valor).
  const propChip =
    'inline-flex items-center gap-1.5 h-8 pl-2.5 pr-2 rounded-full bg-white border border-slate-200 hover:border-slate-300 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20 transition-colors min-w-0';
  const propIcon = 'w-3.5 h-3.5 shrink-0 text-slate-400';
  const propControl =
    'text-xs font-medium bg-transparent border-0 p-0 pr-1 text-slate-800 cursor-pointer focus:outline-none focus:ring-0 min-w-0';

  return (
    <Modal isOpen={isOpen} onClose={onClose} maxWidth="6xl">
      {/* Layout: cabeçalho compacto (identificação, título e propriedades) +
          corpo com a área principal (descrição, subtarefas, detalhes) e o painel
          lateral direito recolhível (comentários, anexos, histórico). Em telas
          < lg o painel vira uma seção empilhada abaixo do conteúdo. */}
      <div className="-m-6 flex flex-col max-h-[88vh] lg:h-[88vh]">
        {/* ===== Cabeçalho ===== */}
        <div className="shrink-0 border-b border-slate-100 bg-slate-50/70 px-6 pt-4 pb-3.5 space-y-2.5">
          {/* Linha 1: projeto, id, ações discretas e fechar */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              {project && (
                <span
                  className="px-2.5 py-1 rounded-md text-xs font-semibold text-white flex items-center gap-1.5 shadow-2xs truncate max-w-[260px]"
                  style={{ backgroundColor: project.color || '#4f46e5' }}
                >
                  {project.name}
                </span>
              )}
              <span className="text-xs text-slate-400 font-mono shrink-0">#{currentTask.id.slice(-6)}</span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleDuplicate}
                title="Duplicar Tarefa"
                className="h-9 px-3 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-white rounded-full transition-colors flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Duplicar</span>
              </button>
              <button
                type="button"
                onClick={handleDelete}
                title="Excluir Tarefa"
                className="h-9 px-3 text-xs font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50 rounded-full transition-colors flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Excluir</span>
              </button>
              <span className="w-px h-6 bg-slate-200 mx-1" aria-hidden="true" />
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar"
                title="Fechar"
                className="w-10 h-10 grid place-items-center shrink-0 text-slate-600 bg-white border border-slate-200 hover:border-brand-600 hover:text-slate-900 rounded-full transition-colors -mr-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Linha 2: título */}
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => handleFieldChange({ title })}
            placeholder="Título da tarefa..."
            aria-label="Título da tarefa"
            className="w-full text-2xl font-extrabold tracking-tight leading-tight text-slate-900 bg-transparent border-none p-0 focus:outline-none focus:ring-0 placeholder:text-slate-300"
          />

          {/* Linha 3: propriedades (ícone + valor) em uma linha flexível.
              Cada chip mantém o controle nativo editável; o title identifica a
              propriedade ao passar o mouse e o aria-label a nomeia para leitores de tela. */}
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <div className={propChip} title="Status">
              <CircleDot className={propIcon} aria-hidden="true" />
              <StatusSelect
                variant="inline"
                aria-label="Status"
                projectId={currentTask.projectId}
                value={status}
                onChange={(newStatus) => {
                  setStatus(newStatus);
                  handleGuardedChange({ status: newStatus });
                }}
              />
            </div>

            <div className={propChip} title="Prioridade">
              <Flag className={`w-3.5 h-3.5 shrink-0 ${PRIORITY_ICON_COLORS[priority] || 'text-slate-400'}`} aria-hidden="true" />
              <select
                aria-label="Prioridade"
                value={priority}
                onChange={(e) => {
                  const newPriority = e.target.value as PriorityLevel;
                  setPriority(newPriority);
                  handleFieldChange({ priority: newPriority });
                }}
                className={`${propControl} field-sizing-content`}
              >
                <option value="Baixa">Baixa</option>
                <option value="Média">Média</option>
                <option value="Alta">Alta</option>
                <option value="Urgente">Urgente</option>
              </select>
            </div>

            <div
              className={`${propChip} max-w-full`}
              title={
                inWorkflow && !canReassignInWorkflow
                  ? 'Responsável — definido pelo fluxo de etapas (só o gerente, Admins e o Proprietário trocam)'
                  : 'Responsável'
              }
            >
              <UserRound className={propIcon} aria-hidden="true" />
              <select
                aria-label="Responsável"
                value={assigneeId}
                disabled={inWorkflow && !canReassignInWorkflow}
                onChange={(e) => {
                  const newId = e.target.value;
                  const member = members.find((m) => m.userId === newId);
                  setAssigneeId(newId);
                  handleGuardedChange({
                    assigneeId: newId,
                    assigneeName: member?.displayName || '',
                    assigneePhoto: member?.photoURL,
                  });
                }}
                className={`${propControl} field-sizing-content max-w-[220px] truncate ${assigneeId ? '' : 'text-slate-400'}`}
              >
                <option value="">Não atribuído</option>
                {members.map((m) => (
                  <option key={m.id} value={m.userId}>
                    {m.displayName} ({ROLE_LABELS[m.role] || m.role})
                  </option>
                ))}
              </select>
            </div>

            <div className={propChip} title="Data de início">
              <CalendarDays className={propIcon} aria-hidden="true" />
              <input
                type="date"
                aria-label="Data de início"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  handleFieldChange({ startDate: e.target.value });
                }}
                className={`${propControl} ${startDate ? '' : 'text-slate-400'}`}
              />
            </div>

            <div className={propChip} title="Prazo">
              <CalendarClock className={propIcon} aria-hidden="true" />
              <input
                type="date"
                aria-label="Prazo"
                value={dueDate}
                onChange={(e) => {
                  setDueDate(e.target.value);
                  handleFieldChange({ dueDate: e.target.value });
                }}
                className={`${propControl} ${dueDate ? '' : 'text-slate-400'}`}
              />
            </div>

            <div
              className={`${propChip} cursor-default`}
              title={
                taskFlow
                  ? `Progresso — ${flowStagesDone} de ${taskFlow.stages.length} etapas concluídas`
                  : totalSubtasks > 0
                    ? `Progresso — calculado: ${completedSubtasks} de ${totalSubtasks} subtarefas concluídas`
                    : 'Progresso — nenhuma subtarefa adicionada'
              }
            >
              <ChartNoAxesColumnIncreasing className={propIcon} aria-hidden="true" />
              <span className="text-xs font-bold text-brand-700 tabular-nums">{calculatedProgress}%</span>
              <div className="w-14" aria-hidden="true">
                <ProgressBar progress={calculatedProgress} size="sm" color="brand" />
              </div>
              <span className="text-[11px] text-slate-400 tabular-nums">
                {taskFlow
                  ? `${flowStagesDone}/${taskFlow.stages.length} etapas`
                  : totalSubtasks > 0
                    ? `${completedSubtasks}/${totalSubtasks}`
                    : 'Sem subtarefas'}
              </span>
            </div>
          </div>
        </div>

        {/* ===== Corpo: área principal + painel lateral ===== */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
          {/* Área principal (espaço de trabalho da tarefa) */}
          {/* Recolhido: respiro à direita para a seta não cobrir o conteúdo */}
          <div
            className={`flex-1 min-w-0 lg:overflow-y-auto p-6 lg:pl-8 space-y-7 transition-[padding] duration-300 ${
              panelOpen ? 'lg:pr-8' : 'lg:pr-14'
            }`}
          >
            {/* Descrição / briefing */}
            <section>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                  Descrição
                </label>
                <button
                  type="button"
                  disabled={aiEnhancingDescription}
                  onClick={handleEnhanceDescription}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-brand-700 bg-brand-50 hover:bg-brand-100 rounded-full transition-colors"
                >
                  <Sparkles className="w-3 h-3 text-brand-600" />
                  {aiEnhancingDescription ? 'Estruturando...' : '✨ Estruturar com IA'}
                </button>
              </div>
              <textarea
                rows={6}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                onBlur={() => handleFieldChange({ description })}
                placeholder="Adicione detalhes, contexto, critérios de entrega ou anotações..."
                className="w-full min-h-[clamp(160px,30vh,360px)] p-3 text-sm text-slate-700 bg-slate-50/70 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 leading-relaxed transition-all resize-y"
              />
            </section>

            {/* Fluxo de etapas (P-002): abaixo da descrição. Tarefa no fluxo não
                tem subtarefas — as etapas fazem esse papel. */}
            <WorkflowPanel task={currentTask} project={project} />

            {/* Subtarefas (só em tarefas sem fluxo) */}
            {!inWorkflow && (
            <section>
              <div className="flex items-center gap-2 pb-2.5 mb-4 border-b border-slate-200">
                <h3 className="text-[15px] font-bold text-slate-900">Subtarefas</h3>
                <span className="text-xs font-extrabold px-2 py-px rounded-full bg-brand-100 text-brand-700 tabular-nums">
                  {completedSubtasks}/{totalSubtasks}
                </span>
              </div>
              <div className="space-y-4">
                {/* AI Subtasks Generation Action */}
                <div className="p-3 bg-gradient-to-r from-brand-50/90 to-blue-50/80 border border-brand-100 rounded-xl flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-brand-600" />
                    <div>
                      <p className="text-xs font-bold text-slate-900">
                        Prisma IA
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Decompor esta tarefa em subtarefas automáticas
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={aiGeneratingSubtasks}
                    onClick={handleGenerateAISubtasks}
                    className="px-3 py-1.5 bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold rounded-full shadow-2xs transition-colors flex items-center gap-1.5"
                  >
                    {aiGeneratingSubtasks ? (
                      'Analisando...'
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Sugerir Subtarefas</span>
                      </>
                    )}
                  </button>
                </div>

                {/* AI Suggested Subtasks Approval Card */}
                {suggestedSubtasks.length > 0 && (
                  <div className="p-4 bg-amber-50/60 border border-amber-200/80 rounded-xl space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                        Sugestões da IA ({suggestedSubtasks.length}):
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleAcceptAllAISubtasks}
                          className="text-xs text-amber-800 font-bold hover:underline"
                        >
                          Aceitar todas
                        </button>
                        <span className="text-amber-300">|</span>
                        <button
                          type="button"
                          onClick={() => setSuggestedSubtasks([])}
                          className="text-xs text-slate-500 hover:text-slate-700"
                        >
                          Descartar
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      {suggestedSubtasks.map((sug, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between p-2 rounded-lg bg-white border border-amber-100 shadow-2xs text-xs"
                        >
                          <span className="font-medium text-slate-800">{sug.title}</span>
                          <div className="flex items-center gap-2">
                            <PriorityBadge priority={sug.priority} size="sm" />
                            <button
                              type="button"
                              onClick={() => handleAcceptAISubtask(sug)}
                              className="p-1 rounded-full text-emerald-600 hover:bg-emerald-50 transition-colors"
                              title="Aceitar subtarefa"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setSuggestedSubtasks((prev) =>
                                  prev.filter((item) => item.title !== sug.title)
                                )
                              }
                              className="p-1 rounded-full text-rose-500 hover:bg-rose-50 transition-colors"
                              title="Descartar"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Existing Subtasks List — uma linha por subtarefa: concluir, título e,
                    à direita, chips compactos (ícone + valor) de prioridade, responsável e
                    prazo. Clicar em um chip troca pelo seletor/input correspondente.
                    Em larguras estreitas os chips quebram para a linha de baixo. */}
                <div className="space-y-1.5">
                  {subtasks.map((sub) => {
                    const isEditing = editingSubtaskId === sub.id;
                    const editingField = editingSubtaskField?.id === sub.id ? editingSubtaskField.field : null;
                    const assigneeLabel = resolveMemberName(members, sub.assigneeId, sub.assigneeName);
                    const isOverdue =
                      !!sub.dueDate && sub.status !== 'Concluído' && isCalendarDateBefore(sub.dueDate);
                    return (
                      <div
                        key={sub.id}
                        className="group flex flex-wrap items-center gap-x-3 gap-y-1.5 px-2.5 py-2 rounded-lg border border-slate-200/80 hover:bg-slate-50/70 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1 basis-[220px]">
                          <button
                            type="button"
                            onClick={() => handleToggleSubtask(sub)}
                            title={sub.status === 'Concluído' ? 'Reabrir subtarefa' : 'Concluir subtarefa'}
                            className="text-slate-400 hover:text-brand-600 transition-colors flex-shrink-0"
                          >
                            {sub.status === 'Concluído' ? (
                              <CheckCircle className="w-5 h-5 text-emerald-600 fill-emerald-100" />
                            ) : (
                              <Circle className="w-5 h-5" />
                            )}
                          </button>
                          {isEditing ? (
                            <input
                              type="text"
                              autoFocus
                              value={editingSubtaskTitle}
                              onChange={(e) => setEditingSubtaskTitle(e.target.value)}
                              onBlur={() => handleSaveEditSubtask(sub.id)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleSaveEditSubtask(sub.id);
                                } else if (e.key === 'Escape') {
                                  handleCancelEditSubtask();
                                }
                              }}
                              className="flex-1 min-w-0 text-sm px-2 py-1 border border-brand-300 rounded-md focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                            />
                          ) : (
                            <span
                              onDoubleClick={() => handleStartEditSubtask(sub)}
                              className={`text-sm cursor-text min-w-0 break-words ${
                                sub.status === 'Concluído'
                                  ? 'line-through text-slate-400'
                                  : 'text-slate-800 font-medium'
                              }`}
                            >
                              {sub.title}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                          {/* Prioridade */}
                          {editingField === 'priority' ? (
                            <select
                              autoFocus
                              value={sub.priority || 'Média'}
                              onChange={(e) => {
                                handleChangeSubtaskPriority(sub.id, e.target.value as PriorityLevel);
                                setEditingSubtaskField(null);
                              }}
                              onBlur={() => setEditingSubtaskField(null)}
                              aria-label="Prioridade da subtarefa"
                              title="Prioridade da subtarefa"
                              className="h-7 text-[11px] font-medium bg-white border border-slate-200 rounded-full pl-2 pr-1 text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                            >
                              <option value="Baixa">Baixa</option>
                              <option value="Média">Média</option>
                              <option value="Alta">Alta</option>
                              <option value="Urgente">Urgente</option>
                            </select>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setEditingSubtaskField({ id: sub.id, field: 'priority' })}
                              title={`Prioridade: ${sub.priority || 'Média'} — clique para alterar`}
                              aria-label={`Prioridade: ${sub.priority || 'Média'}`}
                              className={`inline-flex items-center gap-1 h-7 text-[11px] font-medium px-2 rounded-full border transition-colors hover:opacity-80 ${
                                SUBTASK_PRIORITY_CHIP_STYLES[sub.priority || 'Média']
                              }`}
                            >
                              <Flag className="w-3 h-3" aria-hidden="true" />
                              <span>{sub.priority || 'Média'}</span>
                            </button>
                          )}

                          {/* Responsável */}
                          {editingField === 'assigneeId' ? (
                            <select
                              autoFocus
                              value={sub.assigneeId || ''}
                              onChange={(e) => {
                                handleChangeSubtaskAssignee(sub.id, e.target.value);
                                setEditingSubtaskField(null);
                              }}
                              onBlur={() => setEditingSubtaskField(null)}
                              aria-label="Responsável pela subtarefa"
                              title="Responsável pela subtarefa"
                              className="h-7 text-[11px] font-medium bg-white border border-slate-200 rounded-full pl-2 pr-1 text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500/20 max-w-[160px]"
                            >
                              <option value="">Não atribuído</option>
                              {members.map((m) => (
                                <option key={m.id} value={m.userId}>
                                  {m.displayName}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setEditingSubtaskField({ id: sub.id, field: 'assigneeId' })}
                              title={
                                sub.assigneeId
                                  ? `Responsável: ${assigneeLabel} — clique para alterar`
                                  : 'Sem responsável — clique para atribuir'
                              }
                              aria-label={sub.assigneeId ? `Responsável: ${assigneeLabel}` : 'Atribuir responsável'}
                              className={`inline-flex items-center gap-1 h-7 text-[11px] font-medium rounded-full border transition-colors hover:opacity-80 max-w-[150px] ${
                                sub.assigneeId
                                  ? 'px-2 bg-brand-50 text-brand-700 border-brand-200'
                                  : 'w-7 justify-center bg-slate-50 text-slate-400 border-slate-200 border-dashed'
                              }`}
                            >
                              <UserRound className="w-3 h-3 flex-shrink-0" aria-hidden="true" />
                              {sub.assigneeId && <span className="truncate">{assigneeLabel || 'Não atribuído'}</span>}
                            </button>
                          )}

                          {/* Prazo */}
                          {editingField === 'dueDate' ? (
                            <input
                              autoFocus
                              type="date"
                              value={sub.dueDate || ''}
                              onChange={(e) => {
                                handleChangeSubtaskDueDate(sub.id, e.target.value);
                                setEditingSubtaskField(null);
                              }}
                              onBlur={() => setEditingSubtaskField(null)}
                              aria-label="Prazo da subtarefa"
                              title="Prazo da subtarefa"
                              className="h-7 text-[11px] bg-white border border-slate-200 rounded-full px-2 text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={() => setEditingSubtaskField({ id: sub.id, field: 'dueDate' })}
                              title={
                                sub.dueDate
                                  ? `Prazo: ${formatCalendarDate(sub.dueDate)}${isOverdue ? ' (atrasada)' : ''} — clique para alterar`
                                  : 'Sem prazo — clique para definir'
                              }
                              aria-label={sub.dueDate ? `Prazo: ${formatCalendarDate(sub.dueDate)}` : 'Definir prazo'}
                              className={`inline-flex items-center gap-1 h-7 text-[11px] font-medium rounded-full border transition-colors hover:opacity-80 ${
                                isOverdue
                                  ? 'px-2 bg-red-100 text-red-700 border-red-200'
                                  : sub.dueDate
                                  ? 'px-2 bg-slate-100 text-slate-600 border-slate-200'
                                  : 'w-7 justify-center bg-slate-50 text-slate-400 border-slate-200 border-dashed'
                              }`}
                            >
                              {isOverdue ? (
                                <AlertCircle className="w-3 h-3" aria-hidden="true" />
                              ) : (
                                <CalendarClock className="w-3 h-3" aria-hidden="true" />
                              )}
                              {sub.dueDate && <span>{formatCalendarDate(sub.dueDate)}</span>}
                            </button>
                          )}

                          {/* Ações (aparecem ao passar o mouse) */}
                          {!isEditing && (
                            <button
                              type="button"
                              onClick={() => handleStartEditSubtask(sub)}
                              className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-slate-400 hover:text-brand-600 p-1 transition-opacity"
                              title="Editar subtarefa"
                              aria-label="Editar subtarefa"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteSubtask(sub.id)}
                            className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-slate-400 hover:text-rose-600 p-1 transition-opacity"
                            title="Excluir subtarefa"
                            aria-label="Excluir subtarefa"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Add New Subtask Form */}
                <form onSubmit={handleAddSubtask} className="space-y-1.5">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newSubtaskTitle}
                      onChange={(e) => setNewSubtaskTitle(e.target.value)}
                      placeholder="+ Adicionar nova subtarefa..."
                      className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
                    />
                    <button
                      type="submit"
                      disabled={!newSubtaskTitle.trim()}
                      className="px-3 py-2 bg-brand-600 hover:bg-brand-700 disabled:bg-brand-100 disabled:text-[#9AA3BD] text-white rounded-full text-xs font-bold"
                    >
                      Adicionar
                    </button>
                  </div>

                  {/* Prioridade, responsável e prazo manuais da nova subtarefa */}
                  <div className="flex flex-wrap items-center gap-1.5 pl-1">
                    <select
                      value={newSubtaskPriority}
                      onChange={(e) => setNewSubtaskPriority(e.target.value as PriorityLevel)}
                      title="Prioridade da subtarefa"
                      className="text-[11px] font-medium bg-white border border-slate-200 rounded-md pl-1.5 pr-1 py-1 text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                    >
                      <option value="Baixa">Baixa</option>
                      <option value="Média">Média</option>
                      <option value="Alta">Alta</option>
                      <option value="Urgente">Urgente</option>
                    </select>

                    <select
                      value={newSubtaskAssigneeId}
                      onChange={(e) => setNewSubtaskAssigneeId(e.target.value)}
                      title="Responsável pela subtarefa"
                      className="text-[11px] font-medium bg-white border border-slate-200 rounded-md pl-1.5 pr-1 py-1 text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500/20 max-w-[150px]"
                    >
                      <option value="">Não atribuído</option>
                      {members.map((m) => (
                        <option key={m.id} value={m.userId}>
                          {m.displayName}
                        </option>
                      ))}
                    </select>

                    <input
                      type="date"
                      value={newSubtaskDueDate}
                      onChange={(e) => setNewSubtaskDueDate(e.target.value)}
                      title="Prazo da subtarefa"
                      className="text-[11px] bg-white border border-slate-200 rounded-md px-1.5 py-1 text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                    />
                  </div>
                </form>
              </div>
            </section>
            )}

            {/* Demais informações: tags e metadados */}
            <section className="space-y-4">
              <TagPicker
                selectedTags={selectedTags}
                onChange={(updated) => {
                  setSelectedTags(updated);
                  handleFieldChange({ tags: updated });
                }}
              />
              <div className="pt-3 border-t border-slate-200/80 text-[11px] text-slate-400 flex flex-wrap gap-x-4 gap-y-1">
                <p>Criada por: {resolveMemberName(members, currentTask.creatorId, currentTask.creatorName) || 'Sistema'}</p>
                <p>Data de criação: {new Date(currentTask.createdAt).toLocaleDateString('pt-BR')}</p>
              </div>
            </section>
          </div>

          {/* Botão de recolher/abrir o painel, na divisão entre as colunas (só em lg+) */}
          <div className="relative hidden lg:block w-0 shrink-0">
            <button
              type="button"
              onClick={() => setPanelOpen(!panelOpen)}
              aria-label={panelOpen ? 'Recolher painel lateral' : 'Abrir painel lateral'}
              aria-expanded={panelOpen}
              aria-controls="task-side-panel"
              title={panelOpen ? 'Recolher painel' : 'Abrir comentários, anexos e histórico'}
              className={`absolute top-5 z-10 w-8 h-8 grid place-items-center rounded-full bg-white border border-slate-200 text-slate-600 shadow-sm hover:border-brand-600 hover:text-brand-600 transition-all duration-300 ${
                panelOpen ? '-translate-x-1/2' : '-translate-x-[calc(100%+10px)]'
              }`}
            >
              {panelOpen ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>
          </div>

          {/* Painel lateral direito: Comentários, Anexos, Histórico */}
          <aside
            id="task-side-panel"
            aria-label="Comentários, anexos e histórico"
            className={`shrink-0 w-full bg-slate-50/40 border-t lg:border-t-0 border-slate-100 lg:overflow-hidden transition-[width] duration-300 ease-in-out ${
              panelOpen ? 'lg:w-[352px] lg:border-l' : 'lg:w-0 lg:border-l-0'
            }`}
          >
            <div
              className={`w-full lg:w-[352px] lg:h-full flex flex-col transition-opacity duration-200 ${
                panelOpen ? 'lg:opacity-100' : 'lg:opacity-0 lg:pointer-events-none'
              }`}
              // Fechado (lg+): fora da ordem de tabulação e da árvore de acessibilidade.
              inert={isLargeScreen && !panelOpen ? true : undefined}
            >
              <div className="shrink-0 px-3 pt-3.5 flex border-b border-slate-200 gap-0.5 text-[12.5px] font-semibold overflow-x-auto">
                {panelTabs.map(({ key, label, icon: Icon, count }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActiveTab(key)}
                    className={`flex-1 pb-2.5 px-1 flex items-center justify-center gap-1 whitespace-nowrap transition-colors relative ${
                      activeTab === key
                        ? 'text-slate-900 font-bold [&_svg]:text-brand-600'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{label}</span>
                    <span className="text-[11px] font-extrabold px-1.5 py-px rounded-full bg-brand-100 text-brand-700 tabular-nums">
                      {count}
                    </span>
                    {activeTab === key && (
                      <span className="absolute bottom-0 left-0 right-0 h-[3px] bg-brand-400 rounded-t-[3px]" />
                    )}
                  </button>
                ))}
              </div>

              <div className="flex-1 min-h-0 lg:overflow-y-auto px-3.5 pb-4">
                {/* ABA: COMENTÁRIOS */}
                {activeTab === 'comments' && (
                  <div className="pt-3 space-y-3">
                    <div className="space-y-2">
                      {comments.length === 0 ? (
                        <p className="text-xs text-slate-400 text-center py-6">
                          Nenhum comentário nesta tarefa ainda. Seja o primeiro a comentar!
                        </p>
                      ) : (
                        comments.map((comm) => (
                          <div
                            key={comm.id}
                            className="flex items-start gap-2.5 px-3 py-2 rounded-lg bg-slate-50/70 border border-slate-100"
                          >
                            <Avatar name={resolveMemberName(members, comm.userId, comm.userName) || comm.userName} photoURL={comm.userPhoto} size="sm" />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-slate-900 truncate">
                                  {resolveMemberName(members, comm.userId, comm.userName)}
                                </span>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="text-[11px] text-slate-400">
                                    {new Date(comm.createdAt).toLocaleString('pt-BR', {
                                      dateStyle: 'short',
                                      timeStyle: 'short',
                                    })}
                                  </span>
                                  {user && user.uid === comm.userId && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteComment(comm.id)}
                                      className="text-slate-400 hover:text-rose-600 transition-colors"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </div>
                              <CommentText
                                text={comm.text}
                                members={members}
                                className="text-xs leading-snug text-slate-700 mt-0.5"
                              />
                            </div>
                          </div>
                        ))
                      )}
                    </div>

                    {/* Add comment input */}
                    <form onSubmit={handleAddComment} className="space-y-1.5 pt-1">
                      {/* Formatting toolbar */}
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => applyCommentInlineFormat('**')}
                          title="Negrito"
                          className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-full transition-colors"
                        >
                          <Bold className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => applyCommentInlineFormat('*')}
                          title="Itálico"
                          className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-full transition-colors"
                        >
                          <Italic className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => applyCommentInlineFormat('__')}
                          title="Sublinhado"
                          className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-full transition-colors"
                        >
                          <Underline className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={applyCommentListFormat}
                          title="Lista"
                          className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-full transition-colors"
                        >
                          <List className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-[10px] text-slate-300 ml-1 hidden sm:inline">
                          Use @ para mencionar alguém
                        </span>
                      </div>

                      <div className="relative flex gap-2 items-end">
                        <textarea
                          ref={commentTextareaRef}
                          rows={2}
                          value={newCommentText}
                          onChange={handleCommentTextChange}
                          onKeyDown={handleCommentKeyDown}
                          placeholder="Escreva um comentário ou atualização..."
                          className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 resize-none"
                        />

                        {mentionQuery !== null && (
                          <MentionAutocomplete
                            query={mentionQuery}
                            members={members}
                            onSelect={handleSelectMention}
                          />
                        )}

                        <button
                          type="submit"
                          disabled={!newCommentText.trim()}
                          className="px-3 py-2 bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white rounded-full text-xs font-bold flex items-center gap-1"
                        >
                          <Send className="w-3 h-3" />
                          <span>Enviar</span>
                        </button>
                      </div>
                    </form>
                  </div>
                )}

                {/* ABA: ANEXOS */}
                {activeTab === 'attachments' && (
                  <div className="pt-4 space-y-4">
                    <label className="border-2 border-dashed border-slate-200 hover:border-brand-400 rounded-xl p-6 flex flex-col items-center justify-center cursor-pointer bg-slate-50/50 hover:bg-brand-50/20 transition-all text-center">
                      <Upload className="w-6 h-6 text-brand-600 mb-1" />
                      <span className="text-xs font-semibold text-slate-700">
                        Clique ou arraste arquivos para anexar
                      </span>
                      <span className="text-[11px] text-slate-400 mt-0.5">
                        Documentos, imagens, planilhas ou relatórios
                      </span>
                      <input
                        type="file"
                        multiple
                        onChange={handleFileUpload}
                        className="hidden"
                      />
                    </label>

                    <div className="space-y-2">
                      {attachments.map((att) => (
                        <div
                          key={att.id}
                          className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 bg-white"
                        >
                          <div className="flex items-center gap-2.5">
                            <Paperclip className="w-4 h-4 text-brand-500 flex-shrink-0" />
                            <div>
                              <p className="text-xs font-semibold text-slate-800">{att.name}</p>
                              <p className="text-[10px] text-slate-400">{att.size || 'Anexo'}</p>
                            </div>
                          </div>
                          <a
                            href={att.url}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1 text-slate-400 hover:text-brand-600"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* ABA: HISTÓRICO DE ATIVIDADES */}
                {activeTab === 'history' && (
                  <div className="pt-4 space-y-3">
                    {logs.length === 0 ? (
                      <p className="text-xs text-slate-400 text-center py-6">
                        Nenhuma alteração registrada até o momento.
                      </p>
                    ) : (
                      logs.map((log) => (
                        <div
                          key={log.id}
                          className="flex items-start gap-2.5 text-xs text-slate-600 border-l-2 border-brand-400 pl-3 py-1"
                        >
                          <div>
                            <span className="font-semibold text-slate-800">{resolveMemberName(members, log.userId, log.userName)}</span>{' '}
                            <span className="text-slate-500">{log.action}:</span>{' '}
                            <span className="text-slate-700 font-medium">{log.details}</span>
                            <span className="block text-[10px] text-slate-400 mt-0.5">
                              {new Date(log.createdAt).toLocaleString('pt-BR')}
                            </span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>
          </aside>
        </div>
      </div>
    </Modal>
  );
};

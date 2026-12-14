import React, { useState } from 'react';
import { Project, Task } from '../../types/index.ts';
import { aiService, AIProjectSummary } from '../../services/aiService.ts';
import { Modal } from '../ui/Modal.tsx';
import { Sparkles, CheckCircle2, AlertTriangle, Lightbulb, RefreshCw, Copy } from 'lucide-react';
import { useNotifications } from '../../contexts/NotificationContext.tsx';
import { useProjectStatuses } from '../../hooks/useTaskStatuses.ts';

interface ProjectSummaryAIModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: Project;
  tasks: Task[];
}

export const ProjectSummaryAIModal: React.FC<ProjectSummaryAIModalProps> = ({
  isOpen,
  onClose,
  project,
  tasks,
}) => {
  const { showToast } = useNotifications();
  const { isDone } = useProjectStatuses(project.id);
  const [summary, setSummary] = useState<AIProjectSummary | null>(null);
  const [loading, setLoading] = useState(false);

  const generate = async () => {
    setLoading(true);
    try {
      const res = await aiService.generateProjectSummary(project, tasks, isDone);
      setSummary(res);
      showToast('Resumo executivo gerado pela IA!', 'success');
    } catch (err) {
      showToast('Erro ao gerar resumo executivo.', 'error');
    } finally {
      setLoading(false);
    }
  };

  React.useEffect(() => {
    if (isOpen && !summary && !loading) {
      generate();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const copyToClipboard = () => {
    if (!summary) return;
    const text = `PROJETO: ${project.name}
DIAGNÓSTICO: ${summary.currentSituation}
RESUMO: ${summary.summary}

PRIORIDADES:
${summary.keyPriorities.map((a) => `- ${a}`).join('\n')}

RECOMENDAÇÕES DA IA:
${summary.recommendations.map((r) => `- ${r}`).join('\n')}`;

    navigator.clipboard.writeText(text);
    showToast('Resumo copiado para a área de transferência!', 'info');
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2 text-brand-700">
          <Sparkles className="w-5 h-5 text-brand-600" />
          <span>Resumo Inteligente Gemini — {project.name}</span>
        </div>
      }
      maxWidth="3xl"
    >
      <div className="space-y-6">
        {loading ? (
          <div className="py-16 text-center space-y-4">
            <div className="w-12 h-12 rounded-full border-4 border-brand-200 border-t-brand-600 animate-spin mx-auto" />
            <div>
              <h4 className="text-sm font-semibold text-slate-800">
                O Gemini está analisando o status de todas as tarefas...
              </h4>
              <p className="text-xs text-slate-500 mt-1">
                Avaliando prazos, gargalos e entregas para montar o briefing executivo.
              </p>
            </div>
          </div>
        ) : summary ? (
          <div className="space-y-6">
            {/* Health & Progress Overview Header Card */}
            <div className="p-4 rounded-xl bg-gradient-to-r from-brand-50 to-blue-50 border border-brand-100/90 flex flex-wrap items-center justify-between gap-4">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-brand-600">
                  Diagnóstico Atual
                </span>
                <h4 className="text-base font-bold text-slate-900 mt-0.5">
                  {summary.currentSituation}
                </h4>
              </div>
              <p className="text-xs text-slate-600 max-w-md leading-relaxed">
                {summary.summary}
              </p>
            </div>

            {/* Grid of Key Insights */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Key Priorities */}
              <div className="p-4 rounded-xl border border-brand-100 bg-brand-50/40 space-y-2">
                <h5 className="text-xs font-bold text-brand-900 uppercase tracking-wider flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-brand-600" />
                  <span>Prioridades do Ciclo</span>
                </h5>
                <ul className="space-y-1.5 text-xs text-slate-700">
                  {summary.keyPriorities && summary.keyPriorities.length > 0 ? (
                    summary.keyPriorities.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <span className="text-brand-500 font-bold">•</span>
                        <span>{item}</span>
                      </li>
                    ))
                  ) : (
                    <li className="text-slate-400 italic">Nenhuma prioridade urgente no momento.</li>
                  )}
                </ul>
              </div>

              {/* Strategic Recommendations */}
              <div className="p-4 rounded-xl border border-amber-100 bg-amber-50/40 space-y-2">
                <h5 className="text-xs font-bold text-amber-900 uppercase tracking-wider flex items-center gap-1.5">
                  <Lightbulb className="w-4 h-4 text-amber-600" />
                  <span>Recomendações Práticas</span>
                </h5>
                <ul className="space-y-1.5 text-xs text-slate-700">
                  {summary.recommendations.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-1.5">
                      <span className="text-amber-500 font-bold">•</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Strategic Recommendations */}
            <div className="p-4 rounded-xl border border-brand-100 bg-white shadow-2xs space-y-2">
              <h5 className="text-xs font-bold text-brand-900 uppercase tracking-wider flex items-center gap-1.5">
                <Lightbulb className="w-4 h-4 text-brand-600" />
                <span>Recomendações Práticas da IA</span>
              </h5>
              <div className="space-y-2 text-xs text-slate-700">
                {summary.recommendations.map((rec, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 font-medium"
                  >
                    {rec}
                  </div>
                ))}
              </div>
            </div>

            {/* Actions */}
            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={generate}
                className="inline-flex items-center gap-1.5 text-xs text-slate-600 hover:text-brand-600 font-semibold transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Regerar Análise</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={copyToClipboard}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar Briefing</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-1.5 rounded-full text-xs font-bold bg-brand-600 hover:bg-brand-700 text-white transition-colors"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
};

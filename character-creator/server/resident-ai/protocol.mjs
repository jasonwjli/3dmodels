export const decisionModes = ['action', 'plan', 'review', 'dialogue'];
const identifier = value => typeof value === 'string' && value.length > 0 && value.length <= 512;
const boundedText = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';

export function validateRequest(request) {
  if (!request || typeof request.id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(request.id) ||
      !decisionModes.includes(request.mode) || !request.context || typeof request.context !== 'object') return null;
  const {context} = request;
  if (!Array.isArray(context.options) || context.options.length < 1 || context.options.length > 20 ||
      !context.options.every(option => identifier(option?.id) && identifier(option.kind)) ||
      new Set(context.options.map(option => option.id)).size !== context.options.length ||
      !Array.isArray(context.recent) || context.recent.length > 20 ||
      !context.recent.every(entry => identifier(entry?.id) && typeof entry.text === 'string') ||
      new Set(context.recent.map(entry => entry.id)).size !== context.recent.length) return null;
  return request;
}

export function validateDecision(request, decision) {
  if (!decision || typeof decision !== 'object') return null;
  const {option, steps: suppliedSteps = [], evidence = []} = decision;
  const echoedOption = request.mode === 'action' && Array.isArray(suppliedSteps) &&
    suppliedSteps.length === 1 && suppliedSteps[0] === option;
  const steps = echoedOption ? [] : suppliedSteps;
  const options = new Map(request.context.options.map(item => [item.id, item]));
  const sources = new Set(request.context.recent.map(item => item.id));
  if (!options.has(option) || !Array.isArray(steps) || steps.length > 3 ||
      new Set(steps).size !== steps.length ||
      !Array.isArray(evidence) || evidence.length > 3 || new Set(evidence).size !== evidence.length ||
      !evidence.every(id => sources.has(id))) return null;
  if (steps.length && (!['plan', 'review'].includes(request.mode) || steps[0] !== option ||
      !steps.every(id => ['forage', 'drink', 'explore'].includes(options.get(id)?.kind)))) return null;
  const reason = boundedText(decision.reason, 160);
  if (!reason || (request.mode === 'dialogue' && options.get(option).kind !== 'reply')) return null;
  const say = ['talk', 'reply', 'wish'].includes(options.get(option).kind) ? boundedText(decision.say, 200) : '';
  if (request.mode === 'dialogue' && !say) return null;
  const nextObservation = request.mode === 'review' ? boundedText(decision.nextObservation, 120) : '';
  return {option, reason, steps, evidence, ...(say ? {say} : {}), ...(nextObservation ? {nextObservation} : {})};
}

/**
 * Добавляет обязательные паспортные поля задания в сгенерированный объект задачи.
 * Отделён от SubjectRegistry, чтобы избежать циклических импортов с генераторами.
 */
export function attachTaskPassport(task, meta) {
  if (!task || typeof task !== 'object') {
    throw new TypeError('attachTaskPassport: ожидается объект задачи.');
  }
  if (!meta || typeof meta !== 'object') {
    throw new TypeError('attachTaskPassport: ожидается объект метаданных генератора.');
  }
  return {
    ...task,
    subject: task.subject ?? meta.subject,
    vprYear: task.vprYear ?? meta.vprYear,
    taskNumber: task.taskNumber ?? meta.taskNumber,
    maxPoints: task.maxPoints ?? meta.maxPoints,
    codifierTopic: task.codifierTopic ?? meta.codifierTopic,
  };
}

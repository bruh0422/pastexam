import { api } from './client'

export const aiExamService = {
  getModels() {
    return api.get('/ai-exam/models')
  },

  generateMockExam(params) {
    return api.post('/ai-exam/generate', {
      archive_ids: params.archive_ids,
      model: params.model || null,
      prompt: params.prompt || null,
      // Only send a temperature when asked; Gemini works best with its default
      temperature: params.temperature ?? null,
    })
  },

  getTaskStatus(taskId) {
    return api.get(`/ai-exam/task/${taskId}`)
  },

  deleteTask(taskId) {
    return api.delete(`/ai-exam/task/${taskId}`)
  },

  getApiKeyStatus() {
    return api.get('/ai-exam/api-key')
  },

  updateApiKey(apiKey) {
    return api.put('/ai-exam/api-key', {
      gemini_api_key: apiKey,
    })
  },
}

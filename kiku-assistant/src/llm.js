'use strict';

/**
 * Локальный LLM (Qwen через Ollama / llama.cpp).
 *
 * Контракт:
 *   const chatModel = createChatModel({ model });
 *   chatModel.chat([{ role: 'user', content: '...' }]); // Promise<string>
 */
function createChatModel(options) {
  const model = options && options.model;
  if (!model) {
    throw new Error('Для LLM нужна модель: model');
  }
  return {
    model: model,
    chat: function (messages) {
      // TODO: реализовать через локальный Qwen (Ollama / llama.cpp)
    }
  };
}

module.exports = { createChatModel: createChatModel };

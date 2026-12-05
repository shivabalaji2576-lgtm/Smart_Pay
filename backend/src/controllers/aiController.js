const { z } = require('zod');
const aiService = require('../ai/aiService');
const { ChatbotConversation } = require('../models/SupportAndGovernance');
const ApiError = require('../utils/ApiError');

const chatSchema = z.object({
  message: z.string().trim().min(1, 'Message cannot be empty').max(1000),
  conversationId: z.string().optional(),
});

async function chat(req, res) {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Invalid chat input', 'VALIDATION_ERROR');
  }
  const result = await aiService.chatWithAssistant({
    user: req.user,
    message: parsed.data.message,
    conversationId: parsed.data.conversationId,
  });
  res.json({ success: true, data: result });
}

async function getFinancialSummary(req, res) {
  const summary = await aiService.buildUserFinancialContext(req.user._id);
  res.json({ success: true, data: { summary } });
}

async function getConversations(req, res) {
  const conversations = await ChatbotConversation.find({ userId: req.user._id })
    .sort({ updatedAt: -1 })
    .limit(15);
  res.json({ success: true, data: { conversations } });
}

module.exports = {
  chat,
  getFinancialSummary,
  getConversations,
};

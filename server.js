import dotenv from 'dotenv'
dotenv.config({ path: '.env' })
import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { Server } from 'socket.io';
import bodyParser from 'body-parser';
import * as Y from 'yjs';
// import { GoogleGenAI } from '@google/genai';
import OpenAI from 'openai'; // Uncomment for OpenAI

const app = express();
const server = createServer(app);

app.use(cors({
    origin: '*',
    methods: ['GET', 'POST', 'PATCH', 'DELETE']
}));
app.use(express.json());
app.use(bodyParser.urlencoded({ extended: true }));

const io = new Server(server, {
    cors: {
        origin: '*',
        methods: ['GET', 'POST', 'PATCH', 'DELETE']
    }
});

console.log(process.env.GEMINI_API_KEY)
// Initialize AI - Google GenAI (Free)
// const ai = new GoogleGenAI({
//     apiKey: process.env.GEMINI_API_KEY // Make sure this is set in your .env
// });

// Uncomment below for OpenAI
const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY
});

const users = {};
const rooms = {};
const interviewSessions = {}; // Store interview state per room

// Helper function to call Google GenAI
async function callGeminiAI(prompt) {
    try {
        const response = await ai.models.generateContent({
            model: "gemini-2.0-flash-exp", // Free model
            contents: prompt,
        });
        return response.text;
    } catch (error) {
        console.error('Gemini AI Error:', error);
        throw error;
    }
}

// Uncomment below for OpenAI
async function callOpenAI(prompt, systemPrompt = "You are a helpful assistant.") {
    try {
        const response = await openai.chat.completions.create({
            model: "gpt-4o-mini", // Cheaper model, or use "gpt-4o" for better results
            messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: prompt }
            ],
            temperature: 0.7,
        });
        return response.choices[0].message.content;
    } catch (error) {
        console.error('OpenAI Error:', error);
        throw error;
    }
}

io.on('connection', (socket) => {
    console.log("Socket Connected " + socket.id);
    socket.emit('hello', {
        greeting: 'Hello'
    });

    socket.on("disconnect", () => {
        Object.keys(rooms).map(meetingId => {
            rooms[meetingId].users = rooms[meetingId].users.filter(x => x !== socket.id);
        });
        delete users[socket.id];
    });

    socket.on("join", (data) => {
        const meetingId = data.meetingId;
        users[socket.id] = { meetingId };
        
        if (!rooms[meetingId]) {
            rooms[meetingId] = {
                meetingId,
                users: []
            };
            // Initialize interview session
            interviewSessions[meetingId] = {
                currentQuestionIndex: 0,
                questions: [],
                submissions: [],
                candidatePerformance: [],
                startTime: null,
                endTime: null
            };
        }
        rooms[meetingId].users.push(socket.id);
        console.log("User entered into the room: " + meetingId + " users : " + socket.id);
    });

    // AI Interview Management - Start Interview
    socket.on('startInterview', async (data) => {
        const { meetingId, difficulty, topics, numberOfQuestions } = data;
        
        try {
            const session = interviewSessions[meetingId];
            session.startTime = new Date();

            const prompt = `You are an expert technical interviewer. Generate ${numberOfQuestions || 3} high-quality coding interview questions.

Requirements:
- Difficulty Level: ${difficulty || 'medium'}
- Topics to cover: ${topics?.join(', ') || 'arrays, strings, algorithms, data structures'}
- Each question should be practical and test real problem-solving skills
- Include edge cases and constraints

For each question, provide:
1. A unique ID (1, 2, 3...)
2. A clear, concise title
3. A detailed problem description (2-4 paragraphs)
4. 2-3 concrete examples with input/output
5. Constraints (array size limits, value ranges, etc.)
6. Expected time and space complexity
7. Topics/tags for categorization
8. Difficulty level

IMPORTANT: Return ONLY a valid JSON array with no additional text, markdown formatting, or code blocks. Just pure JSON.

JSON Structure:
[
  {
    "id": 1,
    "title": "Two Sum Problem",
    "description": "Given an array of integers nums and an integer target, return indices of the two numbers such that they add up to target. You may assume that each input would have exactly one solution, and you may not use the same element twice. You can return the answer in any order.",
    "examples": [
      "Input: nums = [2,7,11,15], target = 9\\nOutput: [0,1]\\nExplanation: Because nums[0] + nums[1] == 9, we return [0, 1].",
      "Input: nums = [3,2,4], target = 6\\nOutput: [1,2]"
    ],
    "constraints": [
      "2 <= nums.length <= 10^4",
      "-10^9 <= nums[i] <= 10^9",
      "-10^9 <= target <= 10^9",
      "Only one valid answer exists"
    ],
    "difficulty": "easy",
    "topics": ["array", "hash-table"],
    "timeComplexity": "O(n)",
    "spaceComplexity": "O(n)"
  }
]

Generate the questions now:`;

            // Using Google GenAI
            // const text = await callGeminiAI(prompt);
            
            // Uncomment for OpenAI
            const text = await callOpenAI(prompt, "You are an expert technical interviewer. Generate coding questions in pure JSON format only.");
            
            // Clean and parse JSON
            let cleanText = text.trim();
            cleanText = cleanText.replace(/```json\n?/g, '').replace(/```\n?/g, '');
            cleanText = cleanText.replace(/^[^[\{]*/, '').replace(/[^}\]]*$/, '');
            
            const questions = JSON.parse(cleanText);
            
            interviewSessions[meetingId].questions = questions;
            
            // Broadcast questions to all users in the room
            rooms[meetingId].users.forEach((user) => {
                io.to(user).emit('questionsGenerated', {
                    questions,
                    currentIndex: 0,
                    totalQuestions: questions.length
                });
            });
            
            console.log(`Generated ${questions.length} questions for room ${meetingId}`);
            
        } catch (error) {
            console.error('Error generating questions:', error);
            socket.emit('interviewError', { 
                message: 'Failed to generate questions. Please check your API key and try again.',
                error: error.message 
            });
        }
    });

    // Submit and Evaluate Code
    socket.on('submitCode', async (data) => {
        const { meetingId, code, language, questionId } = data;
        
        try {
            const session = interviewSessions[meetingId];
            const question = session.questions.find(q => q.id === questionId);
            
            if (!question) {
                socket.emit('evaluationError', { message: 'Question not found' });
                return;
            }

            const evaluationPrompt = `You are an expert code reviewer evaluating a candidate's solution in a technical interview.

QUESTION:
Title: ${question.title}
Description: ${question.description}
Expected Complexity: Time ${question.timeComplexity}, Space ${question.spaceComplexity}

CANDIDATE'S SOLUTION:
Language: ${language}
Code:
${code}

EVALUATION CRITERIA:
1. Correctness (40 points): Does the solution solve the problem correctly? Does it handle edge cases?
2. Time Complexity (20 points): How efficient is the algorithm?
3. Space Complexity (15 points): How memory-efficient is it?
4. Code Quality (25 points): Is it readable, well-structured, and following best practices?

Provide a detailed, constructive evaluation. Be fair but thorough.

IMPORTANT: Return ONLY a valid JSON object with no markdown, code blocks, or extra text.

JSON Structure:
{
  "correctness": "correct|partially_correct|incorrect",
  "correctnessScore": 85,
  "correctnessExplanation": "The solution correctly handles most cases but misses...",
  "timeComplexity": "O(n log n)",
  "timeComplexityScore": 75,
  "timeComplexityExplanation": "Uses sorting which is O(n log n). Could be optimized to O(n) using...",
  "spaceComplexity": "O(n)",
  "spaceComplexityScore": 80,
  "spaceComplexityExplanation": "Uses additional array storage...",
  "codeQuality": 85,
  "codeQualityExplanation": "Well-structured with good variable names. Consider adding comments for...",
  "overallScore": 82,
  "feedback": "Good solution overall! The logic is sound and handles most test cases. However, there's room for optimization...",
  "strengths": [
    "Clear variable naming",
    "Handles edge cases well",
    "Good code structure"
  ],
  "weaknesses": [
    "Could be more efficient",
    "Missing inline comments"
  ],
  "suggestions": [
    "Consider using a hash map for O(n) time complexity",
    "Add edge case handling for empty arrays",
    "Use more descriptive variable names"
  ],
  "edgeCasesHandled": ["empty array", "single element"],
  "edgeCasesMissed": ["duplicate values", "negative numbers"]
}

Evaluate now:`;

            // Using Google GenAI
            // const text = await callGeminiAI(evaluationPrompt);
            
            // Uncomment for OpenAI
            const text = await callOpenAI(evaluationPrompt, "You are an expert code reviewer. Return only pure JSON with no formatting.");
            
            // Clean and parse JSON
            let cleanText = text.trim();
            cleanText = cleanText.replace(/```json\n?/g, '').replace(/```\n?/g, '');
            cleanText = cleanText.replace(/^[^{]*/, '').replace(/[^}]*$/, '');
            
            const evaluation = JSON.parse(cleanText);
            
            // Store submission
            session.submissions.push({
                questionId,
                code,
                language,
                evaluation,
                timestamp: new Date()
            });
            
            session.candidatePerformance.push({
                questionId,
                questionTitle: question.title,
                score: evaluation.overallScore,
                correctness: evaluation.correctness
            });
            
            // Broadcast evaluation to all users
            rooms[meetingId].users.forEach((user) => {
                io.to(user).emit('codeEvaluated', {
                    questionId,
                    evaluation,
                    nextQuestionAvailable: session.currentQuestionIndex < session.questions.length - 1,
                    currentProgress: {
                        completed: session.submissions.length,
                        total: session.questions.length
                    }
                });
            });
            
            console.log(`Evaluated code for question ${questionId} in room ${meetingId}. Score: ${evaluation.overallScore}`);
            
        } catch (error) {
            console.error('Error evaluating code:', error);
            socket.emit('evaluationError', { 
                message: 'Failed to evaluate code. Please try again.',
                error: error.message 
            });
        }
    });

    // Move to Next Question
    socket.on('nextQuestion', (data) => {
        const { meetingId } = data;
        const session = interviewSessions[meetingId];
        
        if (session.currentQuestionIndex < session.questions.length - 1) {
            session.currentQuestionIndex++;
            
            rooms[meetingId].users.forEach((user) => {
                io.to(user).emit('questionChanged', {
                    currentIndex: session.currentQuestionIndex,
                    question: session.questions[session.currentQuestionIndex],
                    progress: {
                        current: session.currentQuestionIndex + 1,
                        total: session.questions.length
                    }
                });
            });
            
            console.log(`Moved to question ${session.currentQuestionIndex + 1} in room ${meetingId}`);
        } else {
            // Interview completed
            session.endTime = new Date();
            const avgScore = session.candidatePerformance.length > 0
                ? session.candidatePerformance.reduce((acc, p) => acc + p.score, 0) / session.candidatePerformance.length
                : 0;
            
            rooms[meetingId].users.forEach((user) => {
                io.to(user).emit('interviewCompleted', {
                    averageScore: avgScore,
                    performance: session.candidatePerformance,
                    totalQuestions: session.questions.length,
                    duration: Math.round((session.endTime - session.startTime) / 1000 / 60) // minutes
                });
            });
            
            console.log(`Interview completed in room ${meetingId}. Average score: ${avgScore.toFixed(2)}`);
        }
    });

    // Generate Interview Summary
    socket.on('getInterviewSummary', async (data) => {
        const { meetingId } = data;
        const session = interviewSessions[meetingId];
        
        try {
            const avgScore = session.candidatePerformance.reduce((acc, p) => acc + p.score, 0) / session.candidatePerformance.length;
            const duration = session.endTime ? Math.round((session.endTime - session.startTime) / 1000 / 60) : 0;

            const summaryPrompt = `You are an expert technical interviewer providing a final assessment of a candidate.

INTERVIEW DATA:
Duration: ${duration} minutes
Questions Attempted: ${session.questions.length}
Average Score: ${avgScore.toFixed(2)}/100

QUESTION PERFORMANCE:
${session.candidatePerformance.map((p, i) => `
${i + 1}. ${p.questionTitle}
   - Score: ${p.score}/100
   - Correctness: ${p.correctness}
`).join('')}

DETAILED SUBMISSIONS:
${session.submissions.map((s, i) => `
Question ${i + 1}:
- Language: ${s.language}
- Score: ${s.evaluation.overallScore}/100
- Strengths: ${s.evaluation.strengths?.join(', ') || 'N/A'}
- Weaknesses: ${s.evaluation.weaknesses?.join(', ') || 'N/A'}
`).join('')}

Provide a comprehensive interview summary with hiring recommendation.

IMPORTANT: Return ONLY valid JSON with no markdown or formatting.

JSON Structure:
{
  "overallAssessment": "Detailed 3-4 sentence summary of the candidate's performance...",
  "technicalSkillLevel": "beginner|intermediate|advanced|expert",
  "technicalSkillScore": 75,
  "strengths": [
    "Strong problem-solving approach",
    "Good code organization",
    "Handles edge cases well"
  ],
  "areasForImprovement": [
    "Time complexity optimization",
    "Better variable naming",
    "More comprehensive testing"
  ],
  "problemSolvingAbility": "Strong analytical skills with systematic approach to breaking down problems...",
  "codeQualityAssessment": "Clean, readable code with good structure...",
  "communicationNotes": "Clear explanation of approach...",
  "recommendation": "strong_hire|hire|maybe|no_hire",
  "recommendationReasoning": "Candidate demonstrated strong fundamentals and problem-solving skills...",
  "nextSteps": [
    "Proceed to system design round",
    "Consider for senior role"
  ],
  "confidenceLevel": "high|medium|low"
}

Generate summary now:`;

            // Using Google GenAI
            // const text = await callGeminiAI(summaryPrompt);
            
            // Uncomment for OpenAI
            const text = await callOpenAI(summaryPrompt, "You are an expert interviewer. Return only pure JSON.");
            
            // Clean and parse JSON
            let cleanText = text.trim();
            cleanText = cleanText.replace(/```json\n?/g, '').replace(/```\n?/g, '');
            cleanText = cleanText.replace(/^[^{]*/, '').replace(/[^}]*$/, '');
            
            const summary = JSON.parse(cleanText);
            
            socket.emit('interviewSummary', {
                ...summary,
                averageScore: avgScore,
                duration,
                questionsCompleted: session.submissions.length,
                totalQuestions: session.questions.length
            });
            
            console.log(`Generated summary for room ${meetingId}. Recommendation: ${summary.recommendation}`);
            
        } catch (error) {
            console.error('Error generating summary:', error);
            socket.emit('summaryError', { 
                message: 'Failed to generate summary. Please try again.',
                error: error.message 
            });
        }
    });

    // Existing WebRTC handlers
    socket.on("iceCandidate", ({ candidate }) => {
        const meetingId = users[socket.id]?.meetingId;
        if (!meetingId) return;
        
        const otheruser = rooms[meetingId]?.users || [];
        otheruser.forEach((user) => {
            if (user !== socket.id) {
                io.to(user).emit('iceCandidate', { candidate });
            }
        });
    });

    socket.on('localDescription', ({ description }) => {
        const meetingId = users[socket.id]?.meetingId;
        if (!meetingId) return;
        
        const otheruser = rooms[meetingId]?.users || [];
        otheruser.forEach((user) => {
            if (user !== socket.id) {
                io.to(user).emit('localDescription', { description });
            }
        });
    });

    socket.on('remoteDescription', ({ description }) => {
        const meetingId = users[socket.id]?.meetingId;
        if (!meetingId) return;
        
        const otheruser = rooms[meetingId]?.users || [];
        otheruser.forEach((user) => {
            if (user !== socket.id) {
                io.to(user).emit('remoteDescription', { description });
            }
        });
    });

    socket.on('iceCandidateReply', ({ candidate }) => {
        const meetingId = users[socket.id]?.meetingId;
        if (!meetingId) return;
        
        const otheruser = rooms[meetingId]?.users || [];
        otheruser.forEach((user) => {
            if (user !== socket.id) {
                io.to(user).emit('iceCandidateReply', { candidate });
            }
        });
    });

    socket.on('fileOptions', (data) => {
        const meetingId = users[socket.id]?.meetingId;
        if (!meetingId) return;
        
        const otheruser = rooms[meetingId]?.users || [];
        otheruser.forEach((user) => {
            if (user !== socket.id) {
                io.to(user).emit('fileOptions', data);
            }
        });
    });
});

app.get('/', (req, res) => {
    res.send("AI Interview Platform API - Running");
});

app.get('/health', (req, res) => {
    res.json({ 
        status: 'healthy', 
        activeRooms: Object.keys(rooms).length,
        activeSessions: Object.keys(interviewSessions).length
    });
});

const PORT = process.env.PORT || 5006;
server.listen(PORT, () => {
    console.log(`🚀 AI Interview Server listening on port ${PORT}`);
    console.log(`📊 Health check: http://localhost:${PORT}/health`);
});
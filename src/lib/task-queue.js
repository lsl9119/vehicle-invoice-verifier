// lib/task-queue.js

class TaskQueue {
    constructor(maxConcurrent = 2) {
        this.maxConcurrent = maxConcurrent;
        this.running = 0;
        this.queue = [];
        this.tasks = new Map();

        console.log(`TaskQueue initialized with maxConcurrent=${maxConcurrent}`);
    }

    async add(taskId, taskFn) {
        return new Promise((resolve, reject) => {
            console.log(`Task ${taskId} enqueued (queue length: ${this.queue.length + 1})`);

            this.queue.push({ taskId, taskFn, resolve, reject });
            this.tasks.set(taskId, {
                status: 'queued',
                createdAt: new Date(),
                startedAt: null,
                completedAt: null
            });

            this.process();
        });
    }

    async process() {
        if (this.running >= this.maxConcurrent || this.queue.length === 0) {
            return;
        }

        this.running++;
        const { taskId, taskFn, resolve, reject } = this.queue.shift();

        const taskInfo = this.tasks.get(taskId);
        if (taskInfo) {
            taskInfo.status = 'running';
            taskInfo.startedAt = new Date();
        }

        console.log(`Task ${taskId} started (${this.running}/${this.maxConcurrent})`);

        try {
            const result = await taskFn();

            if (taskInfo) {
                taskInfo.status = 'completed';
                taskInfo.completedAt = new Date();
            }

            resolve(result);
        } catch (error) {
            if (taskInfo) {
                taskInfo.status = 'failed';
                taskInfo.error = error.message;
            }

            reject(error);
        } finally {
            this.running--;
            console.log(`Task ${taskId} finished (running: ${this.running})`);
            this.process();
        }
    }

    getStatus(taskId) {
        return this.tasks.get(taskId);
    }

    getQueueLength() {
        return this.queue.length;
    }

    getRunningCount() {
        return this.running;
    }

    getStats() {
        const statuses = { queued: 0, running: 0, completed: 0, failed: 0 };
        for (const task of this.tasks.values()) {
            statuses[task.status] = (statuses[task.status] || 0) + 1;
        }

        return {
            total: this.tasks.size,
            running: this.running,
            queued: this.queue.length,
            maxConcurrent: this.maxConcurrent,
            statuses
        };
    }
}

module.exports = { TaskQueue };

FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements-command.txt ./requirements-command.txt
RUN pip install --no-cache-dir -r requirements-command.txt
COPY fleetmind_command.py fleetmind_predictions.py ./
EXPOSE 8002
CMD ["uvicorn", "fleetmind_command:app", "--host", "0.0.0.0", "--port", "8002"]

# Everything under s3://marciogh-knowledge/documents/ can be quoted to visitors.

resource "aws_s3_bucket" "knowledge" {
  bucket = "marciogh-knowledge"

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_versioning" "knowledge" {
  bucket = aws_s3_bucket.knowledge.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_public_access_block" "knowledge" {
  bucket                  = aws_s3_bucket.knowledge.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3vectors_vector_bucket" "vectors" {
  vector_bucket_name = "marciogh-vectors"
}

resource "aws_s3vectors_index" "documents" {
  vector_bucket_name = aws_s3vectors_vector_bucket.vectors.vector_bucket_name
  index_name         = "documents"
  data_type          = "float32"
  dimension          = 1024
  distance_metric    = "cosine"

  # The text is too long for filterable metadata, which is limited to 2 KB.
  metadata_configuration {
    non_filterable_metadata_keys = ["AMAZON_BEDROCK_TEXT", "AMAZON_BEDROCK_METADATA"]
  }
}

resource "aws_bedrockagent_knowledge_base" "documents" {
  name     = "marciogh-documents"
  role_arn = "${local.role_arn}/marciogh-knowledge"

  knowledge_base_configuration {
    type = "VECTOR"
    vector_knowledge_base_configuration {
      embedding_model_arn = "arn:aws:bedrock:ap-southeast-2::foundation-model/amazon.titan-embed-text-v2:0"
      embedding_model_configuration {
        bedrock_embedding_model_configuration {
          dimensions          = 1024
          embedding_data_type = "FLOAT32"
        }
      }
    }
  }

  storage_configuration {
    type = "S3_VECTORS"
    s3_vectors_configuration {
      index_arn = aws_s3vectors_index.documents.index_arn
    }
  }
}

resource "aws_bedrockagent_data_source" "documents" {
  name                 = "documents"
  knowledge_base_id    = aws_bedrockagent_knowledge_base.documents.id
  data_deletion_policy = "DELETE"

  data_source_configuration {
    type = "S3"
    s3_configuration {
      bucket_arn         = aws_s3_bucket.knowledge.arn
      inclusion_prefixes = ["documents/"]
    }
  }

  vector_ingestion_configuration {
    chunking_configuration {
      chunking_strategy = "FIXED_SIZE"
      fixed_size_chunking_configuration {
        max_tokens         = 300
        overlap_percentage = 20
      }
    }
  }
}

# A file changes -> S3 -> SQS -> Lambda -> Bedrock syncs the folder.

resource "aws_sqs_queue" "sync" {
  name                       = "marciogh-sync"
  visibility_timeout_seconds = 360    # at least the batching window plus the function timeout
  message_retention_seconds  = 345600 # 4 days
  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.sync_failed.arn
    maxReceiveCount     = 20 # each try is about 6 minutes apart, and a long sync blocks the next
  })
}

resource "aws_sqs_queue" "sync_failed" {
  name                      = "marciogh-sync-failed"
  message_retention_seconds = 1209600 # 14 days
}

data "aws_iam_policy_document" "sync_queue" {
  statement {
    actions   = ["sqs:SendMessage"]
    resources = [aws_sqs_queue.sync.arn]
    principals {
      type        = "Service"
      identifiers = ["s3.amazonaws.com"]
    }
    condition {
      test     = "ArnEquals"
      variable = "aws:SourceArn"
      values   = [aws_s3_bucket.knowledge.arn]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [local.account]
    }
  }
}

resource "aws_sqs_queue_policy" "sync" {
  queue_url = aws_sqs_queue.sync.url
  policy    = data.aws_iam_policy_document.sync_queue.json
}

resource "aws_s3_bucket_notification" "knowledge" {
  bucket = aws_s3_bucket.knowledge.id

  queue {
    queue_arn     = aws_sqs_queue.sync.arn
    events        = ["s3:ObjectCreated:*", "s3:ObjectRemoved:*"]
    filter_prefix = "documents/"
  }

  depends_on = [aws_sqs_queue_policy.sync]
}

data "archive_file" "sync" {
  type        = "zip"
  source_dir  = "${path.module}/../backend/dist/sync"
  output_path = "${path.module}/../backend/dist/sync.zip"
}

resource "aws_cloudwatch_log_group" "sync" {
  name              = "/aws/lambda/marciogh-sync"
  retention_in_days = 14
}

resource "aws_lambda_function" "sync" {
  function_name    = "marciogh-sync"
  role             = "${local.role_arn}/marciogh-sync"
  runtime          = "nodejs24.x"
  architectures    = ["arm64"]
  handler          = "index.handler"
  filename         = data.archive_file.sync.output_path
  source_code_hash = data.archive_file.sync.output_base64sha256
  timeout          = 30

  environment {
    variables = {
      KNOWLEDGE_BASE_ID = aws_bedrockagent_knowledge_base.documents.id
      DATA_SOURCE_ID    = aws_bedrockagent_data_source.documents.data_source_id
    }
  }

  depends_on = [aws_cloudwatch_log_group.sync]
}

resource "aws_lambda_event_source_mapping" "sync" {
  event_source_arn                   = aws_sqs_queue.sync.arn
  function_name                      = aws_lambda_function.sync.arn
  batch_size                         = 1000
  maximum_batching_window_in_seconds = 300 # one sync for a group of uploads
}
